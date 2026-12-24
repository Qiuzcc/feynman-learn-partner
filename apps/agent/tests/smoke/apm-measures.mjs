// Test-only reader for the collector's MeasureBatches protobuf in SDK 1.0.13.
// Only varints, fixed64 doubles and length-delimited fields are present.
function fields(bytes) {
  let offset = 0
  function uint() {
    let n = 0
    for (let factor = 1; factor <= 2 ** 63; factor *= 128) {
      const b = bytes.readUInt8(offset++)
      n += (b & 127) * factor
      if (b < 128) return n
    }
    throw Error('Invalid metric varint')
  }
  const result = {}
  while (offset < bytes.length) {
    const tag = uint()
    const values = (result[tag >>> 3] ??= [])
    switch (tag & 7) {
      case 0:
        values.push(uint())
        break
      case 1:
        values.push(bytes.readDoubleLE(offset))
        offset += 8
        break
      case 2: {
        const size = uint()
        if (offset + size > bytes.length) throw Error('Truncated measure')
        values.push(bytes.subarray(offset, offset + size))
        offset += size
        break
      }
      default:
        throw Error('Unexpected metric wire type')
    }
  }
  return result
}
export function* measures(batches) {
  for (const bytes of batches) {
    for (const batch of fields(bytes)[1]) {
      for (const group of fields(batch)[7] ?? []) {
        const row = fields(group)
        const labels = Object.fromEntries(
          row[1].map(entry => {
            const pair = fields(entry)
            return [pair[1][0].toString(), pair[2][0].toString()]
          }),
        )
        for (const measure of row[2]) {
          const item = fields(measure)
          yield { labels, name: item[2][0].toString(), value: item[3][0] }
        }
      }
    }
  }
}
