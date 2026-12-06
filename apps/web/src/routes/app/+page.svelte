<script lang="ts">
  import { enhance } from "$app/forms";
  import { Badge } from "@airlock/ui/components/ui/badge/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@airlock/ui/components/ui/card/index.js";

  let { data, form } = $props();
</script>

<svelte:head><title>Your agents · Airlock</title></svelte:head>

<section class="flex flex-col gap-3 py-6">
  <div class="flex items-center justify-between gap-3">
    <h1 class="font-heading font-semibold text-2xl">Your agents</h1>
    <Button href="/app/new">Build with chat</Button>
  </div>
  <p class="max-w-prose text-muted-foreground">
    Each agent gets only the capabilities it declares, and anything outbound waits for your approval.
  </p>
  {#if form?.error}<p class="text-destructive text-sm" role="alert">{form.error}</p>{/if}
</section>

{#if data.agents.length}
  <ul class="grid gap-4 sm:grid-cols-2">
    {#each data.agents as agent (agent.name)}
      <li>
        <Card>
          <CardHeader>
            <CardTitle>{agent.name}</CardTitle>
            <CardDescription>{agent.instructions}</CardDescription>
          </CardHeader>
          <CardContent class="flex flex-wrap gap-2">
            {#each agent.capabilities as cap}<Badge>{cap}</Badge>{/each}
          </CardContent>
          <CardFooter>
            <form method="POST" action="?/remove" use:enhance>
              <input type="hidden" name="name" value={agent.name} />
              <Button type="submit" variant="ghost" size="sm">Remove</Button>
            </form>
          </CardFooter>
        </Card>
      </li>
    {/each}
  </ul>
{/if}

{#if data.templates.length}
  <section class="flex flex-col gap-3 pt-10">
    <h2 class="font-heading font-semibold text-lg">
      {data.agents.length ? "Add another" : "Start with one"}
    </h2>
    <ul class="grid gap-4 sm:grid-cols-2">
      {#each data.templates as template (template.name)}
        <li>
          <Card>
            <CardHeader>
              <CardTitle>{template.name}</CardTitle>
              <CardDescription>{template.instructions}</CardDescription>
            </CardHeader>
            <CardContent class="flex flex-wrap gap-2">
              {#each template.capabilities as cap}<Badge>{cap}</Badge>{/each}
            </CardContent>
            <CardFooter>
              <form method="POST" action="?/add" use:enhance>
                <input type="hidden" name="spec" value={JSON.stringify(template)} />
                <Button type="submit" size="sm">Add agent</Button>
              </form>
            </CardFooter>
          </Card>
        </li>
      {/each}
    </ul>
  </section>
{/if}
