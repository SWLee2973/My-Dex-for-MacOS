"use client";
import { useEffect, useState } from "react";

type Display = { id: number; size?: string };

export default function Home() {
  const [displays, setDisplays] = useState<Display[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [status, setStatus] = useState<string>("");
  const [hasDex, setHasDex] = useState(false); // ✅ Electron preload 감지

  useEffect(() => {
    const ok = typeof window !== "undefined" && !!window.Dex;
    setHasDex(ok);

    if (!ok) return; // 브라우저/Vercel에서는 여기서 종료

    (async () => {
      try {
        const list = await window.Dex!.listDisplays();
        setDisplays(list);
        const nonZero = list.map((x) => x.id).filter((id) => id !== 0);
        setSelected(nonZero.length ? Math.min(...nonZero) : list[0]?.id ?? 0);
      } catch (e) {
        console.error(e);
      }
    })();
  }, []);

  const start = async () => {
    try {
      if (!window.Dex) {
        setStatus("Electron 환경이 아님");
        return;
      }
      setStatus("Starting...");
      const res = await window.Dex.startExternal({
        displayId: selected ?? undefined,
      });
      setStatus(String(res)); // 'started' or 'error:...'
      // @typescript-eslint/no-explicit-any
    } catch (e) {
      if (e instanceof Error) setStatus(`error:${e?.message || e}`);
      else setStatus(String(e));
    }
  };
  const stop = async () => {
    if (!window.Dex) {
      setStatus("Electron 환경이 아님");
      return;
    }
    setStatus("Stopping...");
    const res = await window.Dex.stopExternal();
    setStatus(res);
  };

  return (
    <main className="min-h-screen bg-neutral-900 text-neutral-100 p-6 space-y-6">
      <h1 className="text-2xl font-bold">Samsung DeX (External Window Only)</h1>

      {!hasDex && (
        <div className="rounded border border-yellow-600 bg-yellow-950/40 p-4 text-yellow-200">
          <p className="font-semibold mb-1">
            Electron이 아닌 환경에서 열렸습니다.
          </p>
          <ul className="list-disc pl-5 text-sm space-y-1">
            <li>
              Vercel에서 이 페이지를 보는 중이면 정상이에요. 맥 앱(Electron)에서
              실행하면 버튼이 활성화됩니다.
            </li>
            <li>맥 앱을 빌드/설치 후 실행하세요.</li>
          </ul>
        </div>
      )}

      <section className="space-y-2">
        <h2 className="font-semibold">디스플레이 선택</h2>
        <div className="flex flex-wrap gap-2">
          {displays.map((d, i) => (
            <button
              key={d.id + i}
              onClick={() => setSelected(d.id)}
              disabled={!hasDex}
              className={`px-3 py-2 rounded border ${
                selected === d.id
                  ? "bg-blue-600 border-blue-500"
                  : "bg-neutral-800 border-neutral-700"
              } disabled:opacity-50`}
              title={String(d.id)}
            >
              id={d.id}
              {d.size ? ` (${d.size})` : ""}
            </button>
          ))}
          {!displays.length && hasDex && (
            <span className="text-neutral-400">
              디스플레이 목록을 불러오는 중…
            </span>
          )}
        </div>
      </section>

      <section className="flex gap-3">
        <button
          onClick={start}
          disabled={!hasDex}
          className="px-4 py-2 bg-blue-600 rounded disabled:opacity-50"
        >
          Start External
        </button>
        <button
          onClick={stop}
          disabled={!hasDex}
          className="px-4 py-2 bg-gray-600 rounded disabled:opacity-50"
        >
          Stop External
        </button>
      </section>

      <p className="text-sm text-neutral-400">Status: {status || "idle"}</p>
    </main>
  );
}
