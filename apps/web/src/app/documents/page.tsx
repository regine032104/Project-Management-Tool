import { redirect } from "next/navigation";

export default async function Documents({ searchParams }: PageProps<"/documents">) {
  const { project } = await searchParams;
  const params = new URLSearchParams({ view: "documents" });
  if (typeof project === "string" && project) params.set("project", project);
  redirect(`/meetings?${params}`);
}
