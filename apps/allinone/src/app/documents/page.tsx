import Link from "next/link";

import { getDocumentsDB, listCategories, listDocuments, listHolders, listTags, todayStr } from "@/lib/documents/db";

import { DocumentsClient } from "./documents-client";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "证件夹",
};

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<{ status?: string; focus?: string; create?: string }> }) {
  const { status, focus, create } = await searchParams;
  const initialStatus = status === "expiring" || status === "expired" || status === "valid" || status === "upcoming" ? status : "all";
  const db = getDocumentsDB();
  const today = todayStr();
  return (
    <main className="docs-page">
      <Link href="/" className="docs-back">← 工具箱</Link>
      <DocumentsClient
        key={`${initialStatus}-${focus ?? ''}-${create ?? ''}`}
        today={today}
        initialCreate={create === 'document' && !focus}
        initialStatus={initialStatus}
        initialId={focus && /^\d+$/.test(focus) ? Number(focus) : null}
        documents={listDocuments(db, today)}
        holders={listHolders(db)}
        categories={listCategories(db)}
        tags={listTags(db)}
      />
    </main>
  );
}
