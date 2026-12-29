import { OrganizationList } from "@clerk/nextjs";

export const metadata = { title: "Choose a team" };

export default function SelectOrganizationPage() {
  return (
    <OrganizationList
      hidePersonal
      afterSelectOrganizationUrl="/"
      afterCreateOrganizationUrl="/"
    />
  );
}
