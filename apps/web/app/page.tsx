import { BackendStatus } from "@/components/backend-status";

export default function Home() {
  return (
    <main className="flex flex-1 items-center justify-center px-6 py-16">
      <section className="w-full max-w-xl">
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-emerald-400">
          FitProof Studio
        </p>
        <h1 className="mt-4 text-4xl font-semibold tracking-tight text-white sm:text-5xl">
          FitProof Studio is booted.
        </h1>
        <p className="mt-4 text-base leading-7 text-zinc-400">
          Baseline scaffold for Try-On Commerce. This shell checks the API
          health endpoint on load to confirm the frontend and backend are
          talking to each other.
        </p>

        <div className="mt-10 rounded-2xl border border-white/10 bg-white/[0.03] p-6">
          <BackendStatus />
        </div>

        <p className="mt-8 text-xs text-zinc-500">
          M001.1 · Baseline scaffold · No try-on features enabled yet
        </p>
      </section>
    </main>
  );
}
