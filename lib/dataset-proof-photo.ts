const storedProofPhotoPattern = /^\/api\/dataset-proof-photos\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp))$/i;

export function getDatasetProofPhotoFilename(value: string) {
  return storedProofPhotoPattern.exec(value)?.[1] ?? null;
}

export function datasetProofPhotoUrl(filename: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp)$/i.test(filename)) {
    throw new Error("Invalid dataset proof photo filename.");
  }
  return `/api/dataset-proof-photos/${filename}`;
}
