import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { cache } from "react";
import type { Database, Json } from "@/lib/database.types";
import { check } from "@/lib/model";
import { timingSafeEqual } from "node:crypto";

export function env(key: string) {
  const value = process.env[key]?.trim();
  check(value, "Configure " + key);
  return value;
}
export function setting(
  key: string,
  fallback: number,
  low: number,
  high: number,
) {
  const v = Number(process.env[key] || fallback);
  check(Number.isInteger(v) && v >= low && v <= high, "Check " + key);
  return v;
}
export function db() {
  return createClient<Database>(
    env("NEXT_PUBLIC_SUPABASE_URL"),
    env("SUPABASE_SERVICE_ROLE_KEY"),
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}
export function unwrap<T>(result: { data: T; error: unknown }) {
  if (result.error)
    throw Error("Database operation failed. Check configuration and retry.");
  return result.data as NonNullable<T>;
}
export async function control<T = boolean>(op: string, p: object = {}) {
  const { data, error } = await db().rpc("control", { op, p: p as Json });
  if (error) {
    if (error.code === "P0001" && error.message.length < 90)
      throw Error(error.message);
    throw Error(
      "Operation rejected. Check current state, duplicates and configuration.",
    );
  }
  return data as T;
}
export async function limit(key: string, max = 10, seconds = 60) {
  if (!(await control("limit", { key, max, seconds })))
    throw new HttpError(429, "Too many requests. Try later.");
}
export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
export async function session(write = false) {
  const jar = await cookies();
  return createServerClient(
    env("NEXT_PUBLIC_SUPABASE_URL"),
    env("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"),
    {
      cookies: {
        getAll: () => jar.getAll(),
        setAll(list) {
          if (write)
            for (const { name, value, options } of list)
              jar.set(name, value, {
                ...options,
                httpOnly: true,
                sameSite: "lax",
                secure: env("APP_URL").startsWith("https"),
              });
        },
      },
    },
  );
}
export const admin = cache(async function admin(write = false) {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL)
    throw new HttpError(401, "Set up Supabase and admin environment first.");
  const client = await session(write);
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user) throw new HttpError(401, "Please sign in again");
  if (user.id !== env("ADMIN_USER_ID"))
    throw new HttpError(403, "Admin access required");
  return user;
});
export function secret(input: string, key: string) {
  const expected = process.env[key]?.trim() || "";
  if (
    expected.length < 32 ||
    expected === process.env.FAST2SMS_API_KEY ||
    process.env.INTERNAL_WORKER_SECRET ===
      process.env.FAST2SMS_WEBHOOK_SECRET ||
    Buffer.byteLength(input) !== Buffer.byteLength(expected) ||
    !timingSafeEqual(Buffer.from(input), Buffer.from(expected))
  )
    throw new HttpError(401, "Unauthorized");
}
export const hosts = () =>
  (process.env.MEDIA_HOSTS || "")
    .toLowerCase()
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
