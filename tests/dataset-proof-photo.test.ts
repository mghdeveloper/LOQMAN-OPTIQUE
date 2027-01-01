import assert from "node:assert/strict";
import test from "node:test";
import { datasetProofPhotoUrl, getDatasetProofPhotoFilename } from "../lib/dataset-proof-photo";

test("dataset proof photo URLs accept only stored image filenames", () => {
  const filename = "123e4567-e89b-42d3-a456-426614174000.jpg";
  const url = `/api/dataset-proof-photos/${filename}`;

  assert.equal(datasetProofPhotoUrl(filename), url);
  assert.equal(getDatasetProofPhotoFilename(url), filename);
  assert.equal(getDatasetProofPhotoFilename("/api/dataset-proof-photos/../../secret.png"), null);
  assert.equal(getDatasetProofPhotoFilename(`${url}?download=1`), null);
  assert.throws(() => datasetProofPhotoUrl("../secret.png"), /Invalid dataset proof photo filename/);
});
