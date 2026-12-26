import { AuthForm } from "../components/auth/AuthForm";

export default function Signin({
  preserveLocation = false,
}: {
  preserveLocation?: boolean;
}) {
  return <AuthForm initialMode="signin" preserveLocation={preserveLocation} />;
}
