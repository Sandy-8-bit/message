import { Suspense } from "react";
import { redirect } from "next/navigation";
import { admin } from "./db";
import { Loading } from "@/ui/shared";
async function Check({ children }: { children: React.ReactNode }) {
  if (!(await admin().catch(() => null))) redirect("/login");
  return children;
}
export function secure(content: React.ReactNode) {
  return (
    <Suspense fallback={<Loading />}>
      <Check>{content}</Check>
    </Suspense>
  );
}
