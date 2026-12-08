import { Button } from "@narrowleaf/components/button";

export function meta() {
  return [{ title: "Narrowleaf" }];
}

export default function Home() {
  return (
    <main>
      <h1>Narrowleaf</h1>
      <Button disabled>Theme check</Button>
    </main>
  );
}
