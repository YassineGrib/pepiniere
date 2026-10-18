import { useState } from "react"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@workspace/ui/components/alert-dialog"
import { useI18n } from "@workspace/i18n/react"
import type { TeamRow } from "./team-types"

interface TeamDeleteDialogProps {
  member: TeamRow | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: (id: string, kind: "member" | "invitation") => Promise<void>
}

export function TeamDeleteDialog({
  member,
  open,
  onOpenChange,
  onConfirm,
}: TeamDeleteDialogProps) {
  const { t } = useI18n()
  const [loading, setLoading] = useState(false)

  if (!member) return null

  const isInvited = member.status === "pending"

  const handleConfirm = async () => {
    setLoading(true)
    try {
      await onConfirm(member.id, member.kind)
      onOpenChange(false)
    } finally {
      setLoading(false)
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {isInvited
              ? t("team.cancelInviteModal.title")
              : t("team.removeModal.title")}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {isInvited
              ? t("team.cancelInviteModal.description", { email: member.email })
              : t("team.removeModal.description", {
                  name: member.name,
                  email: member.email,
                })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={loading}>
            {isInvited
              ? t("team.cancelInviteModal.cancel")
              : t("team.removeModal.cancel")}
          </AlertDialogCancel>
          <AlertDialogAction
            disabled={loading}
            className="bg-destructive text-white hover:bg-destructive/90"
            onClick={(e) => {
              e.preventDefault()
              void handleConfirm()
            }}
          >
            {loading
              ? isInvited
                ? t("team.cancelInviteModal.confirming")
                : t("team.removeModal.confirming")
              : isInvited
                ? t("team.cancelInviteModal.confirm")
                : t("team.removeModal.confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
