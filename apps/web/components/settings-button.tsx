'use client'

import { useState } from 'react'
import { SettingsIcon } from 'lucide-react'
import { SettingsDialog } from '@/components/settings-dialog'
import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'

/** Gear in the sidebar footer that opens the AI settings dialog. */
export function SettingsButton() {
  const [open, setOpen] = useState(false)

  return (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              aria-label="AI settings"
              onClick={() => setOpen(true)}
            />
          }
        >
          <SettingsIcon className="size-4" />
        </TooltipTrigger>
        <TooltipContent side="right">AI settings</TooltipContent>
      </Tooltip>
      <SettingsDialog open={open} onOpenChange={setOpen} />
    </>
  )
}
