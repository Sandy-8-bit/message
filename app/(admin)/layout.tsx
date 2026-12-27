import { Suspense } from "react";
import { redirect } from "next/navigation";
import { admin } from "@/server/db";
import Shell from "@/ui/shell";
import { Loading } from "@/ui/shared";
async function Guard({ children }: { children: React.ReactNode }) {
  const user = await admin().catch(() => null);
  if (!user) redirect("/login");
  return <Shell email={user.email || "Admin"}>{children}</Shell>;
}
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<Loading />}>
      <Guard>{children}</Guard>
    </Suspense>
  );
}
