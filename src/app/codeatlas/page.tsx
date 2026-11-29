import { redirect } from "next/navigation";
import { workspaceMetadata } from "~/features/codeatlas/metadata";
import {
  repositoryFromSearch,
  workspaceHref,
  type WorkspaceSearchParams,
} from "~/features/codeatlas/workspace-entry";

export const metadata = workspaceMetadata;

export default async function CodeAtlasPage({
  searchParams,
}: {
  searchParams: Promise<WorkspaceSearchParams>;
}) {
  const repository = repositoryFromSearch(await searchParams);
  redirect(repository ? workspaceHref(repository) : "/workspace");
}
