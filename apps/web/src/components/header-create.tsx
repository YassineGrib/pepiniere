"use client"

import { PlusIcon } from "lucide-react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"

import { Button } from "@workspace/ui/components/button"

export function HeaderCreate() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button size="sm" className="gap-1.5 rounded-full px-4">
            <PlusIcon className="size-4" />
            <span>Create</span>
          </Button>
        }
      />

      <DropdownMenuContent align="end" className="w-52 p-2" sideOffset={6}>
        <DropdownMenuItem disabled className="gap-2">
          <PlusIcon className="size-4" />
          <span>Bientôt</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
