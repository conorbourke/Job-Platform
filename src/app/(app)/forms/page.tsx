import { redirect } from "next/navigation";

/** Old link: application forms now live in the Form Filler. */
export default function FormsPage() {
  redirect("/form-filler");
}
