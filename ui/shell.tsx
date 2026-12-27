"use client";
import { Brand, Icon, request, useAction, Feedback } from "./shared";
import Link from "next/link";
import { usePathname } from "next/navigation";
export default function Shell({
  children,
  email,
}: {
  children: React.ReactNode;
  email: string;
}) {
  const path = usePathname();
  const logout = useAction(
    () => request("logout", {}),
    [],
    () => location.replace("/login"),
  );
  const nav = [
    ["/", "send", "Send Messages"],
    ["/history", "history", "History"],
    ["/master", "master", "Settings"],
  ];
  return (
    <div className="md:flex min-h-dvh">
      <aside className="bg-night text-white md:w-56 lg:w-60 shrink-0 md:sticky md:top-0 md:h-dvh flex flex-col p-4 md:p-5">
        <div className="spread md:px-2 md:py-4">
          <Brand />
          <button
            className="md:hidden"
            aria-label="Log out"
            onClick={() => logout.mutate()}
          >
            <Icon name="out" />
          </button>
        </div>
        <p className="hidden md:block text-[11px] uppercase tracking-[.15em] text-teal-100/70 mt-10 mb-4 px-3">
          Workspace
        </p>
        <nav className="flex md:flex-col gap-1 mt-4 md:mt-0">
          {nav.map(([href, icon, text]) => {
            const on =
              path === href || (href !== "/" && path.startsWith(href + "/"));
            return (
              <Link
                key={href}
                href={href}
                aria-current={on ? "page" : undefined}
                className={
                  "flex flex-col md:flex-row items-center max-md:text-center flex-1 md:flex-none gap-2 md:gap-3 rounded-lg px-2 md:px-3 py-3 text-xs md:text-sm font-medium " +
                  (on
                    ? "bg-[#20504b] text-[#91f6cf]"
                    : "text-[#cededc] hover:bg-white/10")
                }
              >
                <Icon name={icon} />
                {text}
              </Link>
            );
          })}
        </nav>
        <div className="hidden md:block mt-auto border-t border-white/15 pt-5">
          <div className="bar mb-4">
            <span className="rounded-full bg-[#315651] text-white size-9 grid place-items-center">
              {email[0]?.toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              Administrator
              <p className="truncate text-xs text-[#b6cdcb]">{email}</p>
            </div>
          </div>
          <button
            disabled={logout.isPending}
            className="bar text-slate-200 px-2 hover:text-white"
            onClick={() => logout.mutate()}
          >
            <Icon name="out" /> Log out
          </button>
        </div>
        <Feedback error={logout.error} />
      </aside>
      <main className={`flex-1 min-w-0 mx-auto p-4 lg:p-8 xl:px-10 space-y-6 ${path === "/" ? "w-full" : "max-w-[1700px]"}`}>
        {children}
      </main>
    </div>
  );
}
