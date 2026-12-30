"use client";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Toaster } from "react-hot-toast";
import type { Template, Config } from "@/lib/model";
export function Provider({ children }: { children: ReactNode }) {
  const [query] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: false,
            refetchOnWindowFocus: false,
            staleTime: 10000,
            gcTime: 60000,
          },
        },
      }),
  );
  return <QueryClientProvider client={query}>{children}<Toaster position="top-right" /></QueryClientProvider>;
}
export async function request<T = boolean>(
  path: string,
  input?: unknown,
  method = input === undefined ? "GET" : "POST",
): Promise<T> {
  const file = input instanceof File;
  const r = await fetch("/api/" + path, {
    method,
    cache: "no-store",
    headers: file ? {} : { "Content-Type": "application/json" },
    body: file ? input : JSON.stringify(input),
  });
  if (
    (r.status === 401 || r.status === 403) &&
    path !== "login" &&
    location.pathname !== "/login" &&
    method === "GET"
  )
    location.replace("/login");
  const result = await r.json().catch(() => null);
  if (!r.ok || !result)
    throw Error(result?.error || "Request failed. Check connection.");
  return result.data;
}
export function useData<T>(path: string, interval: number | false = false) {
  return useQuery({
    queryKey: [path.split(/[/?]/)[0], path],
    queryFn: () => request<T>(path),
    refetchInterval: interval,
  });
}
export function useAction<T>(
  fn: (arg: T) => Promise<unknown>,
  keys: string[] = [],
  done?: () => void,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await Promise.all(
        keys.map((key) => client.invalidateQueries({ queryKey: [key] })),
      );
      done?.();
    },
  });
}
export const poll = Math.max(
  3000,
  Math.min(5000, Number(process.env.NEXT_PUBLIC_POLL_MS) || 4000),
);
export function useCatalog() {
  const info = useData<Config>("config?sync", 300000);
  const list = useQuery({
    queryKey: ["templates", info.data?.synced_at],
    enabled: !!info.data,
    placeholderData: (previous) => previous,
    queryFn: () => request<Template[]>("templates"),
  });
  return {
    config: info.data,
    templates: list.data?.filter((template) => template.sender === info.data?.sender),
    error: info.error || list.error,
  };
}
export function useSearch(value: string) {
  const [search, set] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => set(value), 300);
    return () => clearTimeout(id);
  }, [value]);
  return search;
}
export function Feedback({
  error,
  success,
}: {
  error?: Error | null;
  success?: string;
}) {
  if (error)
    return (
      <div role="alert" className="alert">
        {error.message}
      </div>
    );
  if (success)
    return (
      <p role="status" className="text-brand">
        {success}
      </p>
    );
  return null;
}
export function Loading() {
  return (
    <div
      role="status"
      aria-label="Loading"
      className="h-36 rounded-xl bg-slate-200 motion-safe:animate-pulse"
    />
  );
}
export function Modal({
  title,
  close,
  children,
  busy = false,
  className,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  busy?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={className}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="spread mb-5">
        <h2 className="text-xl">{title}</h2>
        <button
          disabled={busy}
          aria-label="Close"
          className="btn px-3"
          onClick={close}
        >
          ×
        </button>
      </div>
      <div className="space-y-4">{children}</div>
    </dialog>
  );
}
export function Pages({
  page,
  total,
  set,
  size = 50,
}: {
  page: number;
  total: number;
  set: (n: number) => void;
  size?: number;
}) {
  return (
    <div className="bar text-muted text-xs">
      <span>
        {total ? (page - 1) * size + 1 : 0}–{Math.min(total, page * size)} of{" "}
        {total}
      </span>
      <button
        className="btn min-h-8 py-1 px-3"
        disabled={page <= 1}
        onClick={() => set(page - 1)}
        aria-label="Previous page"
      >
        ‹
      </button>
      <button
        className="btn min-h-8 py-1 px-3"
        disabled={page * size >= total}
        onClick={() => set(page + 1)}
        aria-label="Next page"
      >
        ›
      </button>
    </div>
  );
}
export function time(stamp?: string | null) {
  return stamp
    ? new Date(stamp).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        dateStyle: "medium",
        timeStyle: "short",
      }) + " IST"
    : "—";
}
export const consent =
  "I confirm that every selected recipient has opted in to receive these WhatsApp messages. Fast2SMS charges apply.";
export function Icon({ name, size = 19 }: { name: string; size?: number }) {
  const paths: Record<string, string> = {
    send: "M21 3 3 10l8 3 3 8 7-18ZM11 13 21 3",
    history: "M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v6l4 2",
    master: "M4 4h16v16H4zM4 10h16M10 10v10",
    out: "M10 4H4v16h6m-1-8h12m-4-4 4 4-4 4",
    download: "M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4",
    upload: "M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4",
    sync: "M4 11a8 8 0 0 1 14-5l2 3m0-6v6h-6M20 13a8 8 0 0 1-14 5l-2-3m0 6v-6h6",
    people:
      "M3 20v-2a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v2M9 10a3 3 0 1 0 0-6 3 3 0 1 0 0 6M16 5a3 3 0 0 1 0 5m2 4q4 1 3 6",
    bubble: "M21 11a9 9 0 0 1-13 8l-5 2 1-5a9 9 0 1 1 17-5ZM8 10h8m-8 4h5",
    file: "M6 2h8l5 5v15H6zM14 2v6h5M9 12h7m-7 4h7M12 12v7",
  };
  return (
    <svg
      aria-hidden
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Brand() {
  return (
    <div className="bar text-[23px] tracking-tight font-semibold">
      <span className="bg-[#46e2ab] text-night grid place-items-center rounded-xl size-10">
        <Icon name="bubble" size={25} />
      </span>
      Relay
    </div>
  );
}
export function Login() {
  const login = useAction(
    (values: FormData) => request("login", Object.fromEntries(values)),
    [],
    () => location.replace("/"),
  );
  return (
    <main className="min-h-dvh grid place-items-center p-4">
      <form
        className="panel p-8 w-full max-w-[400px] space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          login.mutate(new FormData(e.currentTarget));
        }}
      >
        <Brand />
        <div className="pt-5">
          <h1>Admin sign in</h1>
          <p className="note mt-1">Access your WhatsApp messaging workspace.</p>
        </div>
        <label className="field">
          Email address
          <input type="email" required name="email" autoComplete="username" />
        </label>
        <label className="field">
          Password
          <input
            type="password"
            required
            name="password"
            autoComplete="current-password"
          />
        </label>
        <Feedback error={login.error} />
        <button disabled={login.isPending} className="primary w-full">
          {login.isPending ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </main>
  );
}
