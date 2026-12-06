"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { archivedProjects } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { DocumentsPanel } from "@/components/DocumentsPanel";
import { MeetingsPanel } from "@/components/MeetingsPanel";
import { Icon } from "@/components/icons";
import { Filter, PageHeader, PageTransition } from "@/components/ui";

const VIEWS = [
  { id: "meetings", label: "Meetings", icon: "meetings" },
  { id: "documents", label: "Documents", icon: "documents" },
] as const;

function changeQuery(key: "view" | "project", value: string) {
  const url = new URL(window.location.href);
  if (value) url.searchParams.set(key, value);
  else url.searchParams.delete(key);
  if (url.href === window.location.href) return;
  if (key === "view") window.history.pushState(null, "", url);
  else window.history.replaceState(null, "", url);
}

export default function MeetingsAndDocuments() {
  return <Suspense><Workspace /></Suspense>;
}

function Workspace() {
  const { data } = useWorkspace();
  const asked = useSearchParams();
  const view = VIEWS.find((item) => item.id === asked.get("view"))?.id ?? "meetings";
  const project = data.projects.find((item) => item.id === asked.get("project"))?.id ?? "";
  const archived = archivedProjects(data);

  function href(nextView: typeof view) {
    const params = new URLSearchParams();
    if (nextView !== "meetings") params.set("view", nextView);
    if (project) params.set("project", project);
    const query = params.toString();
    return query ? `/meetings?${query}` : "/meetings";
  }

  return (
    <PageTransition>
      <PageHeader title="Workspace">
        {view !== "documents" && !!data.projects.length && <Filter label="Project" value={project}
          options={[{ id: "", label: "All projects" }, ...data.projects.filter((item) => item.id === project || !archived.has(item.id)).map((item) => ({ id: item.id, label: item.name }))]}
          onChange={(id) => changeQuery("project", id)} />}
      </PageHeader>
      <nav aria-label="Workspace views" className="mb-5 flex gap-1 overflow-x-auto border-b border-line">
        {VIEWS.map((item) => (
          <Link key={item.id} href={href(item.id)} aria-current={view === item.id ? "page" : undefined}
            onNavigate={(e) => { e.preventDefault(); changeQuery("view", item.id === "meetings" ? "" : item.id); }}
            className={`pressable flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-semibold ${view === item.id ? "border-accent text-accent" : "border-transparent text-muted hover:text-ink"}`}>
            <Icon name={item.icon} className="size-4" />{item.label}
          </Link>
        ))}
      </nav>
      {view === "meetings" ? <MeetingsPanel project={project} /> : <DocumentsPanel project={project} onProjectChange={(id) => changeQuery("project", id)} />}
    </PageTransition>
  );
}
