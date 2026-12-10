// Monaco is bundled locally (no CDN) and loaded lazily through ./Editors.tsx.
// Core editor only, plus the two languages we edit (shell scripts and .env files):
// importing all of "monaco-editor" would bundle ~9 MB of unused language workers.
import * as monaco from "monaco-editor/editor/editor.api";
import "monaco-editor/languages/definitions/shell/register";
import "monaco-editor/languages/definitions/ini/register";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import { DiffEditor, Editor, loader } from "@monaco-editor/react";

self.MonacoEnvironment = { getWorker: () => new EditorWorker() };
loader.config({ monaco });

const prefersDark = () => window.matchMedia("(prefers-color-scheme: dark)").matches;

const options = {
  minimap: { enabled: false },
  fontSize: 12,
  scrollBeyondLastLine: false,
  wordWrap: "on" as const,
  automaticLayout: true,
};

export default function CodeEditor({
  value,
  onChange,
  language = "shell",
  readOnly,
  original,
  height = "60vh",
}: {
  value: string;
  onChange?: (v: string) => void;
  language?: string;
  readOnly?: boolean;
  /** When set, shows a read-only side-by-side diff of original vs value. */
  original?: string;
  height?: string;
}) {
  const theme = prefersDark() ? "vs-dark" : "light";
  if (original !== undefined) {
    return (
      <DiffEditor
        height={height}
        language={language}
        theme={theme}
        original={original}
        modified={value}
        options={{ ...options, readOnly: true, renderSideBySide: true }}
      />
    );
  }
  return (
    <Editor
      height={height}
      language={language}
      theme={theme}
      value={value}
      onChange={(v) => onChange?.(v ?? "")}
      options={{ ...options, readOnly }}
    />
  );
}
