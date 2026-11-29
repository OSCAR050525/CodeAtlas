# Public offline evaluation fixtures

Only these historical data files are inputs to the published unit tests:

- `benchmark-dataset.json`: fixed questions and expected evaluation points.
- `source-reference.json`: frozen Zustand source excerpts/files used by `src/server/codeatlas/agent/runtime-evidence.test.ts`.

The source reference identifies `pmndrs/zustand` at Commit `5d66d53be80363b94491868b41325ea058fd16bb`. Its upstream license was retrieved from that exact Commit, not from the latest branch. The MIT copyright and permission notice is preserved in [licenses/zustand-MIT.txt](../../licenses/zustand-MIT.txt). Do not relabel the source as CodeAtlas-authored code.

These fixtures are offline test inputs. They do not establish current model accuracy, reproduce a lost browser Graph, or certify that model answers are correct. The historical browser-recovery investigations, captured responses, screenshots, raw logs, and result files remain local and are excluded from the proposed first-publication snapshot.

Do not remove either JSON file without updating its actual test consumers. Do not publish new evaluation captures before checking for credentials, private repository content, personal paths, and applicable source licenses.
