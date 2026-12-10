export function Welcome() {
  return (
    <div className="flex h-full items-center justify-center p-10 text-center">
      <div className="max-w-sm space-y-2">
        <h1 className="text-xl font-semibold">Anvil</h1>
        <p className="text-sm text-zinc-500">
          Add a client with their Laravel Forge API token to browse their organizations, servers and sites.
        </p>
      </div>
    </div>
  );
}
