"use client"

import * as React from "react"
import { useNavigate, useRouteContext } from "@tanstack/react-router"
import { SearchIcon } from "lucide-react"

import { useI18n } from "@workspace/i18n/react"
import { Button } from "@workspace/ui/components/button"
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@workspace/ui/components/command"

import { navigation } from "@/config/navigation"

export function HeaderSearch() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const { viewer } = useRouteContext({ from: "/_admin" })
  const [open, setOpen] = React.useState(false)

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault()
        setOpen((value) => !value)
      }
    }

    document.addEventListener("keydown", handleKeyDown)

    return () => {
      document.removeEventListener("keydown", handleKeyDown)
    }
  }, [])

  const handleSelect = (url: string) => {
    setOpen(false)
    void navigate({ to: url })
  }

  const visibleGroups = React.useMemo(() => {
    return navigation
      .filter((group) => {
        if (!group.anyPermission || group.anyPermission.length === 0) return true
        return group.anyPermission.some((p) => viewer.permissions.includes(p))
      })
      .map((group) => ({
        ...group,
        items: group.items.filter((item) => {
          if (!item.anyPermission || item.anyPermission.length === 0) return true
          return item.anyPermission.some((p) => viewer.permissions.includes(p))
        }),
      }))
      .filter((group) => group.items.length > 0)
  }, [viewer.permissions])

  return (
    <>
      {/* Desktop search trigger */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="
          relative hidden w-64 md:block
          rounded-lg
          outline-none
          focus-visible:ring-1
          focus-visible:ring-ring
        "
      >
        <SearchIcon
          className="
            absolute start-2.5 top-1/2
            size-4 -translate-y-1/2
            text-muted-foreground
          "
        />

        <div
          className="
            flex h-8 w-full items-center
            rounded-lg
            border border-border/70
            bg-muted/30
            ps-8 pe-12
            text-start text-sm
            text-muted-foreground
            shadow-none
            transition-colors
            hover:bg-muted/50
          "
        >
          {t("header.search")}…
        </div>

        <kbd
          className="
            pointer-events-none
            absolute end-2 top-1/2
            flex h-5 -translate-y-1/2
            items-center gap-0.5
            rounded border border-border/70
            bg-background
            px-1.5
            text-[10px]
            font-medium
            text-muted-foreground
          "
        >
          <span>⌘</span>
          <span>K</span>
        </kbd>
      </button>

      {/* Mobile search */}
      <Button
        variant="ghost"
        size="icon"
        className="
          size-8
          text-muted-foreground
          hover:bg-muted
          hover:text-foreground
          md:hidden
        "
        aria-label={t("header.search")}
        onClick={() => setOpen(true)}
      >
        <SearchIcon className="size-4" />
      </Button>

      {/* Search dialog */}
      <CommandDialog open={open} onOpenChange={setOpen}>
        <Command>
          <CommandInput placeholder={t("header.searchPlaceholder")} />

          <CommandList>
            <CommandEmpty>{t("header.noResults")}</CommandEmpty>

            {visibleGroups.map((group, idx) => (
              <React.Fragment key={group.label}>
                {idx > 0 && <CommandSeparator />}
                <CommandGroup heading={t(group.label)}>
                  {group.items.map((item) => {
                    const Icon = item.icon
                    return (
                      <CommandItem
                        key={item.url}
                        value={`${t(group.label)} ${t(item.title)}`}
                        onSelect={() => handleSelect(item.url)}
                      >
                        {Icon && <Icon className="size-4" />}
                        <span className="min-w-0 flex-1 truncate">{t(item.title)}</span>
                      </CommandItem>
                    )
                  })}
                </CommandGroup>
              </React.Fragment>
            ))}
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  )
}