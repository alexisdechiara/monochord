import { redirect } from "next/navigation";
import { ADMIN_SECTIONS, adminHref } from "@/lib/admin-sections";

/** `/admin` opens the first section. */
export default function AdminIndex() {
  redirect(adminHref(ADMIN_SECTIONS[0]));
}
