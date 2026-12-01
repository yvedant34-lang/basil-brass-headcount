import type { Metadata } from "next";
import { LoginForm } from "@/components/LoginForm";
import { Footer, Nav } from "@/components/Nav";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Enter passcode" };
export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  // Only our own paths, so the link cannot be used to send someone elsewhere.
  const safe = next && /^\/(events|simulator)(\/[\w-]+)?$/.test(next) ? next : "/events";
  return <><Nav here="" /><main id="main" className="wrap section split"><div><h1>For the host</h1><p className="lede">Event pages hold guest names, email addresses and allergies, so they need the passcode.</p></div><LoginForm next={safe} /></main><Footer /></>;
}
