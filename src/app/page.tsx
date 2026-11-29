import { CodeAtlasLanding } from "~/components/landing/codeatlas-landing";
import { codeAtlasMetadata } from "~/features/codeatlas/metadata";

export const metadata = codeAtlasMetadata;

export default function HomePage() {
  return <CodeAtlasLanding />;
}
