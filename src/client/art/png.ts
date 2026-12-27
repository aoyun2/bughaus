/** The checksum of each byte value, for the parts of a PNG file. */
const SUMS = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n })
const BLOCK = 65535

/** A PNG file of some pixels, without compression. `toBlob` compresses, which takes a phone very much longer. */
export function png({ width, height, data }: ImageData): Blob {
  const row = width * 4 + 1, size = row * height, blocks = Math.ceil(size / BLOCK), raw = new Uint8Array(size), pixels = new Uint8Array(data.buffer)
  for (let y = 0; y < height; y++) raw.set(pixels.subarray(y * width * 4, (y + 1) * width * 4), y * row + 1)
  const file = new Uint8Array(8 + 25 + 12 + 2 + blocks * 5 + size + 4 + 12), view = new DataView(file.buffer)
  let at = 8
  file.set([137, 80, 78, 71, 13, 10, 26, 10])
  const part = (name: string, length: number, write: (from: number) => void) => {
    view.setUint32(at, length)
    for (let i = 0; i < 4; i++) file[at + 4 + i] = name.charCodeAt(i)
    write(at + 8)
    let sum = -1
    for (let i = at + 4, end = at + 8 + length; i < end; i++) sum = SUMS[(sum ^ file[i]) & 255] ^ (sum >>> 8)
    view.setUint32(at + 8 + length, ~sum >>> 0)
    at += 12 + length
  }
  // Eight bits for each of red, green, blue and alpha.
  part('IHDR', 13, from => { view.setUint32(from, width); view.setUint32(from + 4, height); file[from + 8] = 8; file[from + 9] = 6 })
  part('IDAT', 2 + blocks * 5 + size + 4, from => {
    file[from] = 0x78; file[from + 1] = 1
    let to = from + 2, a = 1, b = 0
    for (let start = 0; start < size; start += BLOCK) {
      const block = raw.subarray(start, start + BLOCK)
      file[to] = Number(start + BLOCK >= size)
      view.setUint16(to + 1, block.length, true); view.setUint16(to + 3, ~block.length & 65535, true)
      file.set(block, to + 5)
      to += 5 + block.length
    }
    // The sums stay below 2³² for this many bytes.
    for (let i = 0; i < size;) {
      for (const end = Math.min(i + 3800, size); i < end; i++) { a += raw[i]; b += a }
      a %= 65521; b %= 65521
    }
    view.setUint32(to, b * 65536 + a)
  })
  part('IEND', 0, () => {})
  return new Blob([file], { type: 'image/png' })
}
