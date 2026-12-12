'use client'

import { useAiSettings } from '@/components/ai-settings-provider'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn } from 'cn'

type ModelSelectorProps = {
  /** Controlled model id; omit to let the component stay uncontrolled. */
  value?: string
  onChange?: (modelId: string) => void
  disabled?: boolean
  className?: string
  align?: 'start' | 'center' | 'end'
}

/**
 * AI Elements — Model Selector.
 *
 * Populated from the live provider catalog (fetched by the API, never from
 * the database). Used by the chat header to pick the model that answers; the
 * selection defaults to the conversation's last model.
 */
export function ModelSelector({
  value,
  onChange,
  disabled,
  className,
  align = 'end',
}: ModelSelectorProps) {
  const { status, catalog, defaults } = useAiSettings()
  const selected = value ?? defaults?.chatModel ?? null

  return (
    <Select
      value={selected}
      onValueChange={(next) => next && onChange?.(next)}
      disabled={disabled || status !== 'ready'}
    >
      <SelectTrigger
        className={cn('w-[13rem] justify-between', className)}
        aria-label="Select a model"
      >
        <SelectValue
          placeholder={
            status === 'loading' ? 'Loading models…' : 'Select a model'
          }
        />
      </SelectTrigger>
      <SelectContent align={align}>
        {catalog.map((model) => (
          <SelectItem
            key={model.id}
            value={model.id}
            label={model.label}
            className="flex flex-col items-start"
          >
            <span className="font-medium">{model.label}</span>
            <span className="text-muted-foreground text-xs tabular-nums">
              {Math.round(model.contextWindow / 1024)}k context
              {model.supportsThinking ? ' · thinking' : ''}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
