import { useState } from "react"
import { ROLE_KEYS } from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"
import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Label } from "@workspace/ui/components/label"
import type { TeamRow } from "./team-types"

interface TeamChangeRoleDialogProps {
  member: TeamRow | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: (memberId: string, role: string) => Promise<void>
}

// Owner is excluded from roles selectable when assigning/changing a role
const ASSIGNABLE_ROLES = ROLE_KEYS.filter((k) => k !== "owner")

export function TeamChangeRoleDialog({
  member,
  open,
  onOpenChange,
  onConfirm,
}: TeamChangeRoleDialogProps) {
  const { t } = useI18n()
  const [selectedRole, setSelectedRole] = useState<string>("")
  const [loading, setLoading] = useState(false)

  if (!member || member.kind !== "member") return null

  const handleOpen = (nextOpen: boolean) => {
    if (nextOpen) {
      setSelectedRole(member.role)
    }
    onOpenChange(nextOpen)
  }

  const handleSubmit = async () => {
    if (!selectedRole || selectedRole === member.role) {
      onOpenChange(false)
      return
    }
    setLoading(true)
    try {
      await onConfirm(member.id, selectedRole)
      onOpenChange(false)
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("team.changeRoleModal.title")}</DialogTitle>
          <DialogDescription>
            {t("team.changeRoleModal.description", { name: member.name })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label htmlFor="role-select">
              {t("team.changeRoleModal.roleLabel")}
            </Label>
            <select
              id="role-select"
              value={selectedRole}
              onChange={(e) => setSelectedRole(e.target.value)}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs transition-colors focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
            >
              <option value="" disabled>
                {t("team.changeRoleModal.rolePlaceholder")}
              </option>
              {ASSIGNABLE_ROLES.map((role) => {
                let label: string = role
                try {
                  label = t(`team.roles.${role}` as MessageKey) || role
                } catch {
                  label = role
                }
                return (
                  <option key={role} value={role}>
                    {label}
                  </option>
                )
              })}
            </select>
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={loading}
            onClick={() => onOpenChange(false)}
          >
            {t("team.changeRoleModal.cancel")}
          </Button>
          <Button
            type="button"
            disabled={loading || !selectedRole || selectedRole === member.role}
            onClick={handleSubmit}
          >
            {loading
              ? t("team.changeRoleModal.submitting")
              : t("team.changeRoleModal.submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
