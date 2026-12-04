import type { Messages } from "./ja";

export const en: Messages = {
  meta: {
    title:
      "chobitfile — Generate dummy files at exact sizes (images, Office, and more)",
    description:
      "Generate dummy files of a specified size in your browser. Formats: PNG, JPEG, DOCX, XLSX, PPTX, PDF, TXT, CSV, JSON",
  },
  mode: {
    label: "Generation mode",
    size: "By size",
    bulk: "Bulk",
    sample: "Sample PDF",
  },
  form: {
    fileType: "File type",
    size: "Size",
    sizeDescription: "1 MB = 1,048,576 bytes (1024-based)",
    boundary: "Boundary mode",
    boundaryExact: "Exact",
    boundaryUnder: "−1 byte",
    boundaryOver: "+1 byte",
    preview: "Output",
    previewBytes: "bytes",
  },
  bulk: {
    form: {
      count: "Number of files",
      countDescription:
        "Choose from 1 to 10,000 files. Downloads as a single ZIP",
      countUnits: "files",
      fileTypes: "File types",
      selectAll: "Select all",
      directories: "Place in directories",
      directoriesDescription:
        "When enabled, files are randomly placed in directories up to 2 levels deep",
      nameMode: "File names",
      nameModeSequential: "Sequential",
      nameModeRandom: "Random",
      nameLocale: "Random name language",
      nameLocaleEn: "English",
      nameLocaleJa: "Japanese",
      nameModeDescription:
        "Sequential uses chobitfile-0001. Random combines English or Japanese words",
      preview: "Output",
      previewFiles: "files",
      previewZip: "ZIP",
      previewWithDirs: "with directories",
      previewNameSequential: "sequential names",
      previewNameRandomEn: "random (English)",
      previewNameRandomJa: "random (Japanese)",
      typesRequired: "Select at least one file type",
    },
    actions: {
      generate: "Generate ZIP and download",
      generating: "Generating…",
    },
  },
  sample: {
    form: {
      pageCount: "Number of pages",
      pageCountDescription: "Choose from 1 to 1,000 pages (A4 portrait)",
      pageCountUnits: "pages",
      style: "Content style",
      embedFont: "Embed fonts",
      embedFontDescription:
        "Loads M PLUS 1p (about 1.7 MB) and embeds only the glyphs used. When off, no fonts are embedded and the viewer's fonts are used",
      preview: "Output",
      previewPages: "pages",
      previewEmbedded: "fonts embedded",
      previewNotEmbedded: "fonts not embedded",
      encryption: "Encryption",
      password: "Password",
      passwordDescription:
        "Required to open the PDF. 1–32 ASCII letters, digits, and symbols",
      passwordInvalid: "Use 1–32 ASCII letters, digits, and symbols",
      previewPassword: "password",
    },
    encryptions: {
      none: {
        label: "No encryption",
        description: "Writes the PDF without encryption",
      },
      "no-password": {
        label: "Encrypt (no password)",
        description: "Encrypts with AES-256. Opens without a password",
      },
      password: {
        label: "Encrypt (with password)",
        description: "Encrypts with AES-256 and asks for a password to open",
      },
    },
    styles: {
      english: {
        label: "English text",
        description: "Headings and Lorem ipsum paragraphs",
      },
      japanese: {
        label: "Japanese text",
        description: "Headings and Japanese placeholder text",
      },
      table: {
        label: "Table",
        description: "A product-list style table of rows and columns",
      },
      shapes: {
        label: "Shapes",
        description: "Colored rectangles, circles, triangles, and lines",
      },
      numbers: {
        label: "Page numbers",
        description: "A large page number on each page",
      },
      blank: {
        label: "Blank",
        description: "Empty pages",
      },
      mixed: {
        label: "Mixed",
        description:
          "Cycles through English, Japanese, table, shapes, and page numbers",
      },
    },
    actions: {
      generate: "Generate PDF and download",
      generating: "Generating…",
    },
  },
  sections: {
    image: "Images",
    document: "Documents",
    text: "Text",
  },
  actions: {
    generate: "Generate and download",
    generating: "Generating…",
  },
  errors: {
    generateFailed: "Generation failed",
  },
  cli: {
    heading: "Also available as a CLI",
    generateComment: "# Generate a 10MB PDF",
    installComment: "# Install globally",
  },
  lang: {
    label: "Language",
    ja: "日本語",
    en: "English",
  },
  sizeOption: (sizeMb, formattedBytes) =>
    `${sizeMb} MB (${formattedBytes} bytes)`,
};
