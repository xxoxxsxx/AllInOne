import Link from "next/link";
import { Suspense } from "react";
import FundingClient from "./funding-client";
import "./funding.css";

export const metadata = { title: "券商入金 · AllInOne" };
export default function FundingPage() {
  return (
    <main className="funding desk">
      <Link href="/" className="fund-back">
        <span aria-hidden="true">‹</span> 工作台概览
      </Link>
      <Suspense fallback={<p role="status">正在读取台账…</p>}>
        <FundingClient />
      </Suspense>
    </main>
  );
}
