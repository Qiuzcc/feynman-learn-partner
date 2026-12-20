import { gunzipSync, gzipSync } from 'node:zlib'
import { z } from 'zod'

const maxOutputLength = 1024 * 1024
const utf8 = new TextDecoder('utf-8', { fatal: true })
const result = z.object({
  utterances: z
    .array(
      z
        .object({
          definite: z.boolean(),
          start_time: z.int().nonnegative(),
          end_time: z.int(),
          text: z.string(),
        })
        .refine(u => !u.definite || u.end_time >= u.start_time),
    )
    .optional(),
})
const status = z.object({
  code: z.int().optional(),
  result: z.unknown().optional(),
})
const results = z.union([result, z.array(result)]).optional()

// V1, 4-byte header, no sequence. The big-endian size counts compressed bytes.
function encode(type: number, format: number, body: Uint8Array) {
  const data = gzipSync(body)
  const header = Buffer.alloc(8)
  header.set([0x11, type, format, 0])
  header.writeUInt32BE(data.length, 4)
  return Buffer.concat([header, data])
}

export function startFrame(model: string, uid: string) {
  const body = {
    user: { uid },
    audio: { format: 'pcm', codec: 'raw', rate: 16000, bits: 16, channel: 1 },
    request: { model_name: model, show_utterances: true, result_type: 'full' },
  }
  return encode(0x10, 0x11, Buffer.from(JSON.stringify(body)))
}

export function audioFrame(pcm: Uint8Array, last = false) {
  return encode(last ? 0x22 : 0x20, 0x01, pcm)
}

export function decodeFrame(frame: Buffer) {
  const version = frame.readUInt8(0)
  let offset = (version & 15) * 4
  const type = frame.readUInt8(1) >> 4
  const flags = frame.readUInt8(1) & 15
  const format = frame.readUInt8(2)
  const last = Boolean(flags & 2)
  if (version >> 4 !== 1 || offset < 4 || flags > 3)
    throw new Error('Invalid header')
  if (type === 0xf) {
    // Provider error code followed by length and a private diagnostic.
    if (frame.readUInt32BE(offset + 4) !== frame.length - offset - 8)
      throw new Error('Invalid error length')
    return { error: true } as const
  }
  if (type !== 9 || (format !== 0x10 && format !== 0x11))
    throw new Error('Unsupported response')
  if (flags & 1) {
    const sequence = frame.readInt32BE(offset)
    // The documented final response example has a positive sequence despite bit 1.
    if (!sequence || (!last && sequence < 0))
      throw new Error('Invalid sequence')
    offset += 4
  }
  const size = frame.readUInt32BE(offset)
  const payload = frame.subarray(offset + 4)
  if (size !== payload.length || size > maxOutputLength)
    throw new Error('Invalid response length')
  const json =
    format === 0x11 ? gunzipSync(payload, { maxOutputLength }) : payload
  const { code, result: raw } = status.parse(JSON.parse(utf8.decode(json)))
  if (code && code !== 20_000_000) return { error: true } as const
  const parsed = results.parse(raw)
  const items = Array.isArray(parsed) ? parsed : [parsed]
  const utterances = items.flatMap(item => item?.utterances ?? [])
  return { error: false, last, utterances } as const
}
