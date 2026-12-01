import Link from "next/link";
import { Footer, Nav } from "@/components/Nav";
export default function NotFound() { return <><Nav here="" /><main id="main" className="wrap section"><h1>Not here</h1><p className="lede">This page does not exist, or the event was never accepted. <Link href="/events" style={{ textDecoration: "underline" }}>See all events</Link>.</p></main><Footer /></>; }
