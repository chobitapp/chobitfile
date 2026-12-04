import type { SamplePdfEncryption, SamplePdfStyle } from "../../lib/types";

export const ja = {
  meta: {
    title:
      "chobitfile 指定サイズの画像やオフィスファイルなどのダミーを生成するツール",
    description:
      "指定サイズの画像やオフィスファイルなどのダミーを生成するツール。対応フォーマット PNG, JPEG, DOCX, XLSX, PPTX, PDF, TXT, CSV, JSON",
  },
  mode: {
    label: "生成モード",
    size: "サイズ指定",
    bulk: "大量生成",
    sample: "サンプル PDF",
  },
  form: {
    fileType: "ファイル形式",
    size: "サイズ",
    sizeDescription: "1 MB = 1,048,576 バイト（1024 系）",
    boundary: "境界モード",
    boundaryExact: "ちょうど",
    boundaryUnder: "−1 バイト",
    boundaryOver: "+1 バイト",
    preview: "生成内容",
    previewBytes: "バイト",
  },
  bulk: {
    form: {
      count: "ファイル数",
      countDescription:
        "1〜10,000 件まで指定できます。ZIP にまとめてダウンロードします",
      countUnits: "件",
      fileTypes: "ファイル形式",
      selectAll: "すべて選択",
      directories: "ディレクトリに配置",
      directoriesDescription:
        "有効にすると、最大2階層までのディレクトリにファイルをランダム配置します",
      nameMode: "ファイル名",
      nameModeSequential: "連番",
      nameModeRandom: "ランダム",
      nameLocale: "ランダム名の言語",
      nameLocaleEn: "英語",
      nameLocaleJa: "日本語",
      nameModeDescription:
        "連番は chobitfile-0001 形式。ランダムは英単語または日本語の単語組み合わせ",
      preview: "生成内容",
      previewFiles: "ファイル",
      previewZip: "ZIP",
      previewWithDirs: "ディレクトリあり",
      previewNameSequential: "連番",
      previewNameRandomEn: "ランダム（英語）",
      previewNameRandomJa: "ランダム（日本語）",
      typesRequired: "形式を1つ以上選んでください",
    },
    actions: {
      generate: "ZIP を生成してダウンロード",
      generating: "生成中…",
    },
  },
  sample: {
    form: {
      pageCount: "ページ数",
      pageCountDescription: "1〜1,000 ページまで指定できます（A4 縦）",
      pageCountUnits: "ページ",
      style: "内容のスタイル",
      embedFont: "フォントを埋め込む",
      embedFontDescription:
        "M PLUS 1p（約 1.7 MB）を読み込み、使った文字だけを PDF に埋め込みます。オフのときは埋め込まず、閲覧環境のフォントで表示されます",
      preview: "生成内容",
      previewPages: "ページ",
      previewEmbedded: "フォント埋め込み",
      previewNotEmbedded: "フォント埋め込みなし",
      encryption: "暗号化",
      password: "パスワード",
      passwordDescription:
        "開くときに入力するパスワードです。半角の英数字と記号で 1〜32 文字",
      passwordInvalid: "半角の英数字と記号で 1〜32 文字にしてください",
      previewPassword: "パスワード",
    },
    encryptions: {
      none: {
        label: "暗号化しない",
        description: "暗号化せずに書き出します",
      },
      "no-password": {
        label: "暗号化する（パスワードなし）",
        description:
          "AES-256 で暗号化します。開くときにパスワードは求められません",
      },
      password: {
        label: "暗号化する（パスワードあり）",
        description: "AES-256 で暗号化し、開くときにパスワードを求めます",
      },
    },
    styles: {
      english: {
        label: "英文テキスト",
        description: "見出しと Lorem ipsum の段落",
      },
      japanese: {
        label: "日本語テキスト",
        description: "見出しと日本語のダミー文章",
      },
      table: {
        label: "表",
        description: "商品一覧のような行と列の表",
      },
      shapes: {
        label: "図形",
        description: "色付きの四角形・円・三角形・線",
      },
      numbers: {
        label: "ページ番号",
        description: "ページ番号を大きく表示",
      },
      blank: {
        label: "白紙",
        description: "何も描かれていないページ",
      },
      mixed: {
        label: "ミックス",
        description:
          "ページごとに英文・日本語・表・図形・ページ番号を順に切り替え",
      },
    },
    actions: {
      generate: "PDF を生成してダウンロード",
      generating: "生成中…",
    },
  },
  sections: {
    image: "画像",
    document: "ドキュメント",
    text: "テキスト",
  },
  actions: {
    generate: "生成してダウンロード",
    generating: "生成中…",
  },
  errors: {
    generateFailed: "生成に失敗しました",
  },
  cli: {
    heading: "CLI でも使えます",
    generateComment: "# 10MBのPDFファイルを生成",
    installComment: "# グローバルにインストール",
  },
  lang: {
    label: "言語",
    ja: "日本語",
    en: "English",
  },
  sizeOption: (sizeMb: number, formattedBytes: string) =>
    `${sizeMb} MB（${formattedBytes} バイト）`,
} as const;

export type Messages = {
  meta: {
    title: string;
    description: string;
  };
  mode: {
    label: string;
    size: string;
    bulk: string;
    sample: string;
  };
  form: {
    fileType: string;
    size: string;
    sizeDescription: string;
    boundary: string;
    boundaryExact: string;
    boundaryUnder: string;
    boundaryOver: string;
    preview: string;
    previewBytes: string;
  };
  bulk: {
    form: {
      count: string;
      countDescription: string;
      countUnits: string;
      fileTypes: string;
      selectAll: string;
      directories: string;
      directoriesDescription: string;
      nameMode: string;
      nameModeSequential: string;
      nameModeRandom: string;
      nameLocale: string;
      nameLocaleEn: string;
      nameLocaleJa: string;
      nameModeDescription: string;
      preview: string;
      previewFiles: string;
      previewZip: string;
      previewWithDirs: string;
      previewNameSequential: string;
      previewNameRandomEn: string;
      previewNameRandomJa: string;
      typesRequired: string;
    };
    actions: {
      generate: string;
      generating: string;
    };
  };
  sample: {
    form: {
      pageCount: string;
      pageCountDescription: string;
      pageCountUnits: string;
      style: string;
      embedFont: string;
      embedFontDescription: string;
      preview: string;
      previewPages: string;
      previewEmbedded: string;
      previewNotEmbedded: string;
      encryption: string;
      password: string;
      passwordDescription: string;
      passwordInvalid: string;
      previewPassword: string;
    };
    encryptions: Record<
      SamplePdfEncryption,
      {
        label: string;
        description: string;
      }
    >;
    styles: Record<
      SamplePdfStyle,
      {
        label: string;
        description: string;
      }
    >;
    actions: {
      generate: string;
      generating: string;
    };
  };
  sections: {
    image: string;
    document: string;
    text: string;
  };
  actions: {
    generate: string;
    generating: string;
  };
  errors: {
    generateFailed: string;
  };
  cli: {
    heading: string;
    generateComment: string;
    installComment: string;
  };
  lang: {
    label: string;
    ja: string;
    en: string;
  };
  sizeOption: (sizeMb: number, formattedBytes: string) => string;
};
