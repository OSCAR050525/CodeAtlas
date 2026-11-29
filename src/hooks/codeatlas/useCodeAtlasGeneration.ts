import {
  useDiagramStream,
  type UseDiagramStreamOptions,
} from "~/hooks/diagram/useDiagramStream";

/** Prepared for CodeAtlas's generation UI; does not start a request on mount. */
export function useCodeAtlasGeneration(
  options: Omit<UseDiagramStreamOptions, "cancellationMode">,
) {
  return useDiagramStream({
    ...options,
    cancellationMode: "request_abort",
  });
}
