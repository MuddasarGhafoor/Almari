export type KdfSettings = { memory: number; iterations: number; parallelism: number };

/** 64 MB and 3 rounds: slow for someone guessing, under a second for the owner. */
export const KDF: KdfSettings = { memory: 64 * 1024, iterations: 3, parallelism: 1 };
