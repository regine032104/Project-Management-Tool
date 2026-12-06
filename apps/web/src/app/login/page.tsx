"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import { LoginScreen, safePath, useAuth } from "@/components/auth";

function Login() {
  const { account } = useAuth();
  const router = useRouter();
  const next = safePath(useSearchParams().get("next"));
  // Someone who is already signed in has nothing to do here.
  useEffect(() => { if (account) router.replace(next); }, [account, next, router]);
  if (account === undefined || account) return <p role="status" className="p-8 text-center text-sm text-muted">One moment…</p>;
  return <LoginScreen next={next} />;
}

export default function LoginPage() {
  return <Suspense fallback={null}><Login /></Suspense>;
}
