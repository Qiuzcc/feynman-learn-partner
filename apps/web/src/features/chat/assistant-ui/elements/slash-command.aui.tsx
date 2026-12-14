import {
  ComposerPrimitive,
  useAuiState,
  type TriggerAdapter,
  type TriggerItem,
} from '@assistant-ui/react'
import type { FC } from 'react'

export const KNOWLEDGE_DOC_COMMAND_ID = 'knowledge-doc'

// 命令名导出复用：欢迎页 Hero 的流程胶囊与弹层文案保持一致。
export const KNOWLEDGE_DOC_COMMAND_LABEL = '生成知识文档'

const KNOWLEDGE_DOC_ITEM: TriggerItem = {
  id: KNOWLEDGE_DOC_COMMAND_ID,
  type: 'command',
  label: KNOWLEDGE_DOC_COMMAND_LABEL,
  description: '从当前会话生成 markdown 知识文档',
}

// 无分类 + search：输入 "/" 即直接展示命令项，无需先选分类。
const knowledgeDocSlashAdapter: TriggerAdapter = {
  categories: () => [],
  categoryItems: () => [],
  search: query => {
    const normalized = query.trim().toLowerCase()
    if (!normalized) return [KNOWLEDGE_DOC_ITEM]
    return [KNOWLEDGE_DOC_ITEM].filter(item =>
      `${item.label}${item.description ?? ''}`
        .toLowerCase()
        .includes(normalized),
    )
  },
}

export const KnowledgeDocSlashCommand: FC<{ onExecute: () => void }> = ({
  onExecute,
}) => {
  const disabled = useAuiState(state => state.thread.messages.length === 0)

  return (
    <ComposerPrimitive.TriggerPopover
      char="/"
      adapter={knowledgeDocSlashAdapter}
      className="aui-composer-command-popover bg-popover text-popover-foreground absolute bottom-full left-0 z-30 mb-2 w-72 rounded-md border p-1 shadow-md"
    >
      <ComposerPrimitive.TriggerPopover.Action
        onExecute={() => {
          if (!disabled) onExecute()
        }}
        removeOnExecute
      />
      <ComposerPrimitive.TriggerPopoverItems>
        {items =>
          items.map((item, index) => (
            <ComposerPrimitive.TriggerPopoverItem
              key={item.id}
              item={item}
              index={index}
              disabled={disabled}
              className="aui-composer-command-item hover:bg-accent data-[highlighted]:bg-accent flex w-full flex-col items-start gap-0.5 rounded-sm px-2 py-1.5 text-start text-sm outline-none disabled:pointer-events-none disabled:opacity-50"
            >
              <span className="font-medium">{item.label}</span>
              {item.description ? (
                <span className="text-muted-foreground text-xs">
                  {item.description}
                </span>
              ) : null}
            </ComposerPrimitive.TriggerPopoverItem>
          ))
        }
      </ComposerPrimitive.TriggerPopoverItems>
    </ComposerPrimitive.TriggerPopover>
  )
}
