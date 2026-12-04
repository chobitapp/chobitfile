import { concatBytes, utf8 } from "../lib/bytes";

/**
 * PDF の標準セキュリティハンドラ（AES-256、/V 5 /R 6）。
 * ISO 32000-2 の 7.6.4 に従い、ユーザーパスワードとオーナーパスワードから
 * /U /UE /O /OE /Perms を作り、文字列とストリームを AES-256-CBC で暗号化する
 */
export type PdfEncryptor = {
  /** トレーラーから参照する /Encrypt 辞書（それ自体は暗号化しない） */
  readonly encryptDict: string;
  /** トレーラーの /ID に入れる 16 バイト */
  readonly fileId: Uint8Array;
  /** 文字列やストリームの中身を暗号化する。先頭 16 バイトが IV になる */
  encrypt(data: Uint8Array): Promise<Uint8Array>;
};

export type PdfEncryptionOptions = {
  /** 開くときに求めるパスワード。空文字列なら開くのにパスワードが要らない */
  userPassword: string;
  /** 権限を変えられるパスワード。省略時はユーザーパスワードと同じ */
  ownerPassword?: string;
};

/**
 * 許可フラグ。R6 ではビット 1・2 を 0、残りを 1 にするとすべてを許可する。
 * 印刷やコピーの制限は扱わないので、常にすべて許可する
 */
const PERMISSIONS = -4;

function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}

/**
 * Web Crypto の型は ArrayBuffer を持つ Uint8Array しか受け付けないので、
 * SharedArrayBuffer の可能性を型の上で除く
 */
function buf(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  return bytes as Uint8Array<ArrayBuffer>;
}

async function importAesKey(key: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", buf(key), "AES-CBC", false, [
    "encrypt",
  ]);
}

/**
 * パディングなしの AES-CBC。Web Crypto は必ず PKCS#7 のパディングを足すので、
 * 入力が 16 バイトの倍数のときに末尾のパディング 1 ブロック分を捨てる
 */
async function aesCbcNoPadding(
  key: Uint8Array,
  iv: Uint8Array,
  data: Uint8Array,
): Promise<Uint8Array> {
  if (data.byteLength % 16 !== 0) {
    throw new Error("パディングなしの AES は 16 バイトの倍数しか扱えません");
  }
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-CBC", iv: buf(iv) },
    await importAesKey(key),
    buf(data),
  );
  return new Uint8Array(encrypted, 0, data.byteLength);
}

const HASH_ALGORITHMS = ["SHA-256", "SHA-384", "SHA-512"] as const;

/**
 * ISO 32000-2 の Algorithm 2.B。パスワードとソルトから 32 バイトのハッシュを作る。
 * userData はオーナーパスワードのときだけ /U の 48 バイトを渡す
 */
export async function hashR6(
  password: Uint8Array,
  salt: Uint8Array,
  userData: Uint8Array = new Uint8Array(0),
): Promise<Uint8Array> {
  let k: Uint8Array = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      buf(concatBytes([password, salt, userData])),
    ),
  );
  let e: Uint8Array = new Uint8Array(0);
  // 64 回以上繰り返し、最後に作った E の末尾バイトが (回数 - 32) 以下になったら終える
  for (let round = 0; round < 64 || (e.at(-1) ?? 0) > round - 32; round++) {
    const unit = concatBytes([password, k, userData]);
    const k1 = new Uint8Array(unit.byteLength * 64);
    for (let i = 0; i < 64; i++) k1.set(unit, i * unit.byteLength);
    e = await aesCbcNoPadding(k.subarray(0, 16), k.subarray(16, 32), k1);
    // 先頭 16 バイトを大きな整数とみたときの mod 3。256 ≡ 1 (mod 3) なので各バイトの和で求まる
    let sum = 0;
    for (let i = 0; i < 16; i++) sum += e[i] ?? 0;
    const algorithm = HASH_ALGORITHMS[sum % 3] ?? "SHA-256";
    k = new Uint8Array(await crypto.subtle.digest(algorithm, buf(e)));
  }
  return k.subarray(0, 32);
}

function hex(bytes: Uint8Array): string {
  return `<${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}>`;
}

/**
 * /U（または /O）と /UE（または /OE）を作る（Algorithm 8・9）。
 * userData はオーナー用のときだけ /U を渡す
 */
async function passwordEntries(
  password: Uint8Array,
  fileKey: Uint8Array,
  userData?: Uint8Array,
): Promise<{ hash: Uint8Array; encryptedKey: Uint8Array }> {
  const validationSalt = randomBytes(8);
  const keySalt = randomBytes(8);
  const hash = concatBytes([
    await hashR6(password, validationSalt, userData),
    validationSalt,
    keySalt,
  ]);
  const encryptedKey = await aesCbcNoPadding(
    await hashR6(password, keySalt, userData),
    new Uint8Array(16),
    fileKey,
  );
  return { hash, encryptedKey };
}

/** /Perms（Algorithm 10）。許可フラグをファイル鍵で暗号化し、改ざんを検出できるようにする */
async function permsEntry(fileKey: Uint8Array): Promise<Uint8Array> {
  const block = new Uint8Array(16);
  const view = new DataView(block.buffer);
  view.setInt32(0, PERMISSIONS, true);
  view.setUint32(4, 0xffffffff, true);
  block.set(utf8("Tadb"), 8); // T = メタデータも暗号化する
  block.set(randomBytes(4), 12);
  // 1 ブロックだけなので、IV が 0 の CBC は ECB と同じになる
  return aesCbcNoPadding(fileKey, new Uint8Array(16), block);
}

export async function createPdfEncryptor(
  options: PdfEncryptionOptions,
): Promise<PdfEncryptor> {
  const userPassword = utf8(options.userPassword);
  const ownerPassword = utf8(options.ownerPassword ?? options.userPassword);
  // R6 のパスワードは UTF-8 で 127 バイトまで
  if (userPassword.byteLength > 127 || ownerPassword.byteLength > 127) {
    throw new Error("パスワードは UTF-8 で 127 バイトまでです");
  }

  const fileKey = randomBytes(32);
  const user = await passwordEntries(userPassword, fileKey);
  const owner = await passwordEntries(ownerPassword, fileKey, user.hash);
  const perms = await permsEntry(fileKey);

  const encryptDict = [
    "<< /Filter /Standard /V 5 /R 6 /Length 256",
    "/CF << /StdCF << /Type /CryptFilter /CFM /AESV3 /AuthEvent /DocOpen >> >>",
    "/StmF /StdCF /StrF /StdCF",
    `/O ${hex(owner.hash)} /U ${hex(user.hash)}`,
    `/OE ${hex(owner.encryptedKey)} /UE ${hex(user.encryptedKey)}`,
    `/P ${PERMISSIONS} /Perms ${hex(perms)} /EncryptMetadata true >>`,
  ].join(" ");

  const key = await importAesKey(fileKey);
  return {
    encryptDict,
    fileId: randomBytes(16),
    // AESV3 はオブジェクトごとの鍵を作らず、ファイル鍵をそのまま使う
    async encrypt(data) {
      const iv = randomBytes(16);
      const encrypted = await crypto.subtle.encrypt(
        { name: "AES-CBC", iv: buf(iv) },
        key,
        buf(data),
      );
      return concatBytes([iv, new Uint8Array(encrypted)]);
    },
  };
}

export { hex as pdfHexString };
