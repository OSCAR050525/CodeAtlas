import { CodeAtlasWorkspace } from "~/components/codeatlas/codeatlas-workspace";
import { workspaceMetadata } from "~/features/codeatlas/metadata";
import {
  repositoryFromSearch,
  type WorkspaceSearchParams,
} from "~/features/codeatlas/workspace-entry";

export const metadata = workspaceMetadata;

export default async function WorkspacePage({
  searchParams,
}: {
  searchParams: Promise<WorkspaceSearchParams>;
}) {
  const repository = repositoryFromSearch(await searchParams);
  return (
    <CodeAtlasWorkspace
      key={repository ? `${repository.username}/${repository.repo}` : "demo"}
      initialRepository={repository}
    />
  );
}
