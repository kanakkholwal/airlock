interface CloudBinding {
	fetch(request: Request): Promise<Response>;
}

declare global {
	namespace App {
		interface Locals {
			user: { id: string; name: string; email: string } | null;
		}
		interface Platform {
			env: { CLOUD: CloudBinding };
		}
	}
}

export {};
