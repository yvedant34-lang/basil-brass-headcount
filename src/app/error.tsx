"use client";
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) { return <main className="wrap section"><h1>Something broke</h1><p className="lede">No email was sent because of this. Try again, and check System health if it keeps happening.</p><p style={{ marginTop: 24 }}><button className="btn" onClick={reset}>Try again</button></p></main>; }
