import { createCn } from 'cn/config'

export const cn = createCn({
  extend: {
    classGroups: {
      'font-size': [
        {
          text: [
            '2xs',
            'hero',
            'page',
            'stat',
            'title',
            'body',
            'meta',
            'caption',
          ],
        },
      ],
    },
  },
})
