/** What the files of a database may take together once their columns are out, and `pause`, asked
 * between two parts of the work: it lets others work, and throws when this is to end. */
export interface Room {
  left: number;
  pause(): Promise<void>;
}
/** LZ4 in its frame, of `size` bytes once out. */
export declare function unlz4(
  data: Uint8Array,
  size: number,
  pause: Room["pause"],
): Promise<Uint8Array>;
/** Zstandard, of `size` bytes once out, never more, whatever its frames say. */
export declare function unzstd(data: Uint8Array, size: number): Uint8Array;
/** The stream of an Arrow file, or of a stream itself, its columns not compressed. */
export declare function arrowStream(file: Uint8Array, room: Room): Promise<Uint8Array>;
//# sourceMappingURL=arrow.d.ts.map
