import Link from "next/link";

import { getDocumentsDB, listCategories, listDocuments, listHolders, listTags } from "@/lib/documents/db";

import { DocumentsClient } from "./documents-client";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "证件夹",
};

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<{ status?: string; focus?: string }> }) {
  const { status, focus } = await searchParams;
  const initialStatus = status === "expiring" || status === "expired" || status === "valid" || status === "upcoming" ? status : "all";
  const db = getDocumentsDB();
  return (
    <main className="docs-page">
      <Link href="/" className="docs-back">← 工具箱</Link>
      <DocumentsClient
        key={`${initialStatus}-${focus ?? ''}`}
        initialStatus={initialStatus}
        initialId={focus && /^\d+$/.test(focus) ? Number(focus) : null}
        documents={listDocuments(db)}
        holders={listHolders(db)}
        categories={listCategories(db)}
        tags={listTags(db)}
      />
    </main>
  );
}
