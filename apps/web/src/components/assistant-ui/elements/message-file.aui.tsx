import { File, getFileHref } from './file'

import { Image as MessageImage } from './image'

import { type FileMessagePartComponent } from '@assistant-ui/react'

export const MessageFile: FileMessagePartComponent = part => {
  const image =
    typeof part.mimeType === 'string' &&
    typeof part.data === 'string' &&
    part.mimeType.toLowerCase().startsWith('image/')
      ? getFileHref(part.data, part.mimeType, part.sourceType)
      : null
  if (!image) return <File {...part} />
  return (
    <MessageImage
      type="image"
      image={image}
      status={part.status}
      {...(typeof part.filename === 'string' && { filename: part.filename })}
    />
  )
}
