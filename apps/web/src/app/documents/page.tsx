import { redirect } from "next/navigation";

export default async function Documents({ searchParams }: PageProps<"/documents">) {
  const { view, project } = await searchParams;
  const params = new URLSearchParams({ view: view === "files" ? "files" : "documents" });
  if (typeof project === "string" && project) params.set("project", project);
  redirect(`/meetings?${params}`);
}
