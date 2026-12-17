import { useState } from "react";
import { FileUp, Download } from "lucide-react";
const template =
  "uid,project,model,ts,tin,tout,cached,latency,ok\ndemo001,Search,example,2025-02-01 08:30:00,900,60,300,420,1\n";
type Preview = { n: number; projects: number; tin: number; tout: number };
export function Import({ done }: { done: (n: number) => void }) {
  const [preview, set] = useState<Preview>(),
    [text, store] = useState(""),
    [busy, wait] = useState(false),
    [err, error] = useState("");
  async function check(file?: File) {
    wait(true);
    error("");
    try {
      if (file && file.size > 2000000) throw Error("文件超过 2 MB");
      const content = file ? await file.text() : text;
      const r = await fetch("/api/csv", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, confirm: !file }),
      });
      const result = await r.json();
      if (!r.ok) throw Error(result.detail);
      if (file) {
        store(content);
        set(result);
      } else done(result.inserted);
    } catch (e) {
      error(e instanceof Error ? e.message : "请检查文件");
      set(undefined);
      store("");
    } finally {
      wait(false);
    }
  }
  return (
    <section className="import">
      <h2>导入本机请求</h2>
      <p>
        先核对记录数和用量，再写入本机数据库。仅限 UTF-8 CSV，每批最多 5,000
        行、2 MB。请移除密钥、对话内容和个人信息。
      </p>
      <div className="actions">
        <label className="file">
          <FileUp size={16} />
          选择 CSV
          <input
            type="file"
            accept=".csv"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) {
                set(undefined);
                check(file);
              }
            }}
          />
        </label>
        <a
          href={"data:text/csv;charset=utf-8," + encodeURIComponent(template)}
          download="usage.csv"
        >
          <Download size={16} />
          下载模板
        </a>
      </div>
      {busy && <p>正在处理…</p>}
      {err && <p role="alert">{err}</p>}
      {preview && (
        <>
          <p role="status">
            预览 · {preview.n} 条请求，{preview.projects} 个项目，输入{" "}
            {preview.tin}，输出 {preview.tout} Token
          </p>
          <div className="actions">
            <button
              disabled={busy}
              className="download"
              onClick={() => check()}
            >
              确认导入
            </button>
            <button
              disabled={busy}
              onClick={() => {
                set(undefined);
                store("");
              }}
            >
              取消
            </button>
          </div>
        </>
      )}
    </section>
  );
}
