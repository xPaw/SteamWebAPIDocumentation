import { defineComponent, markRaw, ref } from 'vue';
import ApiParameter from './ApiParameter.vue';
import AppLink from './AppLink.vue';
import HighlightedSearchMethod from './HighlightedSearchMethod';
import HomePage from './HomePage.vue';
import { usePageHead } from './head';
import {
	type ApiInterface,
	type ApiMethod,
	type ApiMethodParameter,
	type ApiServices,
	interfaces,
	type SidebarGroupData,
} from './interfaces';
import { ApiSearcher } from './search';
import { parseInterfaceFromUrl } from './url';

const sidebar = ref<HTMLElement | null>(null);
const inputSearch = ref<HTMLInputElement | null>(null);
const inputApiKey = ref<HTMLInputElement | null>(null);
const inputAccessToken = ref<HTMLInputElement | null>(null);

export default defineComponent({
	components: {
		ApiParameter,
		AppLink,
		HighlightedSearchMethod,
		HomePage,
	},
	props: {
		initialInterface: {
			type: String,
			default: '',
		},
	},
	provide() {
		return {
			setInterface: this.setInterface,
		};
	},
	data() {
		const groupsMap = new Map<string, number>();
		const groupsData = new Map<number, SidebarGroupData>(
			// biome-ignore format: too verbose
			[
				// Order of apps here defines the order in the sidebar
				[0, { name: 'Steam', icon: 'steam.jpg', open: true, methods: {} }],
				[730, { name: 'Counter-Strike 2', icon: 'cs2.jpg', open: true, methods: {} }],
				[570, { name: 'Dota 2', icon: 'dota.jpg', open: true, methods: {} }],
				[440, { name: 'Team Fortress 2', icon: 'tf.jpg', open: true, methods: {} }],
				[1422450, { name: 'Deadlock', icon: 'deadlock.jpg', open: true, methods: {} }],
				[620, { name: 'Portal 2', icon: 'portal2.jpg', open: false, methods: {} }],
				[1046930, { name: 'Dota Underlords', icon: 'underlords.jpg', open: false, methods: {} }],
				[583950, { name: 'Artifact Classic', icon: 'artifact.jpg', open: false, methods: {} }],
				[1269260, { name: 'Artifact Foundry', icon: 'artifact.jpg', open: false, methods: {} }],

				// Beta apps
				[247040, { name: 'Dota 2 Experimental', icon: 'dota.jpg', open: false, methods: {} }],
				[2305270, { name: 'Dota 2 Staging', icon: 'dota.jpg', open: false, methods: {} }],
				[3488080, { name: 'Deadlock Experimental', icon: 'deadlock.jpg', open: false, methods: {} }],
				[3781850, { name: 'Deadlock Unknown', icon: 'deadlock.jpg', open: false, methods: {} }],
			],
		);

		const steamGroup = groupsData.get(0)!;

		for (const interfaceName in interfaces) {
			const interfaceAppid = interfaceName.match(/_(?<appid>[0-9]+)$/);

			if (interfaceAppid) {
				const appid = parseInt(interfaceAppid.groups!.appid, 10);

				groupsMap.set(interfaceName, appid);

				let group = groupsData.get(appid);

				if (!group) {
					group = {
						name: `App ${appid}`,
						icon: 'steam.jpg',
						open: false,
						methods: {},
					};

					groupsData.set(appid, group);
				}

				group.methods[interfaceName] = interfaces[interfaceName];
			} else {
				steamGroup.methods[interfaceName] = interfaces[interfaceName];
			}

			for (const methodName in interfaces[interfaceName]) {
				const method = interfaces[interfaceName][methodName];

				for (const parameter of method.parameters) {
					parameter._value = '';

					if (parameter.type === 'bool') {
						parameter.manuallyToggled = false;
					}
				}
			}
		}

		return {
			userData: {
				webapi_key: '',
				access_token: '',
				steamid: '',
				format: 'json',
				favorites: new Set<string>(),
			},
			keyInputType: 'password',
			hasValidWebApiKey: false,
			hasValidAccessToken: false,
			accessTokenExpiration: 0,
			accessTokenSteamId: null,
			accessTokenAudience: [],
			accessTokenVisible: false,
			currentFilter: '',
			search: markRaw(new ApiSearcher(interfaces)),
			highlightedMethods: markRaw([] as ApiMethod[]),
			interfaces,
			groupsMap,
			groupsData,
			sidebarOpen: false,
		};
	},
	setup(props) {
		const currentInterface = ref(
			props.initialInterface && Object.hasOwn(interfaces, props.initialInterface) ? props.initialInterface : '',
		);
		usePageHead(currentInterface);

		return {
			currentInterface,
			sidebar,
			inputSearch,
			inputApiKey,
			inputAccessToken,
		};
	},
	watch: {
		'userData.format'(value: string): void {
			localStorage.setItem('format', value);
		},
		'userData.webapi_key'(value: string): void {
			if (this.isFieldValid('webapi_key')) {
				localStorage.setItem('webapi_key', value);
			} else {
				localStorage.removeItem('webapi_key');
			}
		},
		'userData.access_token'(value: string): void {
			try {
				// steamLoginSecure cookie value is "<steamid>||<jwt>", URL-encoded
				const decodedValue = decodeURIComponent(value);
				const separatorIndex = decodedValue.indexOf('||');

				if (separatorIndex !== -1) {
					this.userData.access_token = decodedValue.substring(separatorIndex + 2);
					return;
				}

				if (/^[\w-]+\.[\w-]+\.[\w-]+$/.test(value)) {
					const jwt = value.split('.');
					const payload = jwt[1].replace(/-/g, '+').replace(/_/g, '/');
					const token = JSON.parse(atob(payload));

					this.accessTokenExpiration = token.exp * 1000;
					this.accessTokenAudience = token.aud;
					this.accessTokenSteamId = token.sub;

					if (token.sub && !this.userData.steamid) {
						this.userData.steamid = token.sub;
					}
				} else {
					throw new Error('Invalid token format (or empty)');
				}
			} catch (e) {
				console.log((e as Error).message);
				this.accessTokenExpiration = 0;
				this.accessTokenSteamId = null;
				this.accessTokenAudience = [];
			}

			if (this.isFieldValid('access_token')) {
				localStorage.setItem('access_token', value);
			} else {
				localStorage.removeItem('access_token');
			}
		},
		'userData.steamid'(value: string): void {
			if (this.isFieldValid('steamid')) {
				localStorage.setItem('steamid', value);

				this.fillSteamidParameter();
			} else {
				localStorage.removeItem('steamid');
			}
		},
		currentFilter(newFilter: string, oldFilter: string): void {
			if (!newFilter) {
				this.$nextTick(this.scrollInterfaceIntoView);

				if (oldFilter) {
					this.sidebar!.scrollTop = 0;
				}
			} else {
				this.setInterface('');

				if (!oldFilter) {
					this.sidebar!.scrollTop = 0;
				}
			}
		},
	},
	mounted(): void {
		try {
			this.userData.format = localStorage.getItem('format') || 'json';
			this.userData.steamid = localStorage.getItem('steamid') || '';
			this.userData.webapi_key = localStorage.getItem('webapi_key') || '';
			this.userData.access_token = localStorage.getItem('access_token') || '';

			const favoriteStrings = JSON.parse(localStorage.getItem('favorites') || '[]');

			for (const favorite of favoriteStrings) {
				const [favoriteInterface, favoriteMethod] = favorite.split('/', 2);

				if (
					Object.hasOwn(this.interfaces, favoriteInterface) &&
					Object.hasOwn(this.interfaces[favoriteInterface], favoriteMethod)
				) {
					this.interfaces[favoriteInterface][favoriteMethod].isFavorite = true;

					this.userData.favorites.add(favorite);
				}
			}
		} catch (e) {
			console.error(e);
		}

		// Backwards compat: redirect old hash-based URLs
		if (location.hash.length > 1 && location.pathname === '/') {
			const hashValue = location.hash.substring(1);
			const split = hashValue.split('/', 2);
			const iface = split[0];

			if (Object.hasOwn(this.interfaces, iface)) {
				const method = split.length > 1 ? split[1] : null;
				history.replaceState({}, '', `/${iface}${method ? `#${method}` : ''}`);
				this.setInterface(iface, method, true);
			}
		} else {
			const [iface, method] = parseInterfaceFromUrl();

			if (iface) {
				this.setInterface(iface, method, true);
			}
		}

		this.$nextTick(this.scrollInterfaceIntoView);

		window.addEventListener('popstate', () => {
			const [iface, method] = parseInterfaceFromUrl();
			this.setInterface(iface, method, true);
		});

		this.bindGlobalKeybind();

		window.matchMedia('(max-width: 991px)').addEventListener('change', (e) => {
			if (!e.matches && this.sidebarOpen) {
				this.closeSidebar();
			}
		});
	},
	computed: {
		sortedFavorites(): string[] {
			return [...this.userData.favorites].sort((a, b) => a.localeCompare(b));
		},
		sidebarInterfaces(): Map<number, SidebarGroupData> {
			const interfaces = this.filteredInterfaces;

			if (this.currentFilter) {
				return new Map<number, SidebarGroupData>([
					[
						-1,
						{
							name: 'Search results',
							icon: '',
							open: true,
							methods: interfaces,
						},
					],
				]);
			}

			return this.groupsData;
		},
		filteredInterfaces(): ApiServices {
			for (const method of this.highlightedMethods) {
				delete method.highlight;
			}

			this.highlightedMethods.length = 0;

			if (!this.currentFilter) {
				return this.interfaces;
			}

			const matchedInterfaces: ApiServices = {};
			const hits = this.search.search(this.currentFilter);

			for (const match of hits) {
				if (!matchedInterfaces[match.interface]) {
					matchedInterfaces[match.interface] = {};
				}

				const method = this.interfaces[match.interface][match.method];
				method.highlight = match.indices;
				this.highlightedMethods.push(method);
				matchedInterfaces[match.interface][match.method] = method;
			}

			return matchedInterfaces;
		},
		currentInterfaceMethods(): ApiInterface {
			return this.interfaces[this.currentInterface];
		},
		uriDelimeterBeforeKey() {
			return this.hasValidAccessToken || this.hasValidWebApiKey ? '?' : '';
		},
		formatAccessTokenExpirationDate(): string {
			const formatter = new Intl.DateTimeFormat('en-US', {
				hourCycle: 'h23',
				dateStyle: 'medium',
				timeStyle: 'short',
			});

			return formatter.format(this.accessTokenExpiration);
		},
	},
	methods: {
		async setInterface(iface: string, method: string | null = null, setFromUrl = false): Promise<void> {
			let currentInterface = iface;
			let currentMethod = method;

			if (!Object.hasOwn(this.interfaces, currentInterface)) {
				currentInterface = '';
				currentMethod = null;
			} else if (currentMethod !== null && !Object.hasOwn(this.interfaces[currentInterface], currentMethod)) {
				currentMethod = null;
			}

			this.currentInterface = currentInterface;

			if (this.sidebarOpen && currentInterface) {
				this.closeSidebar();
			}

			if (!setFromUrl && !currentMethod && document.scrollingElement) {
				document.scrollingElement.scrollTop = 0;
			}

			if (!setFromUrl) {
				const newPath = currentInterface ? `/${currentInterface}` : '/';
				const newUrl = currentMethod ? `${newPath}#${currentMethod}` : newPath;

				if (location.pathname !== newPath) {
					history.pushState({}, '', newUrl);
				} else if (currentMethod) {
					history.replaceState({}, '', newUrl);
				}
			}

			if (currentMethod) {
				await this.$nextTick();
				document.getElementById(currentMethod)?.scrollIntoView();
			}
		},
		fillSteamidParameter(): void {
			if (!this.userData.steamid) {
				return;
			}

			for (const interfaceName in this.interfaces) {
				for (const methodName in this.interfaces[interfaceName]) {
					for (const parameter of this.interfaces[interfaceName][methodName].parameters) {
						if (!parameter._value && parameter.name.includes('steamid')) {
							parameter._value = this.userData.steamid;
						}
					}
				}
			}
		},
		isFieldValid(field: string): boolean {
			switch (field) {
				case 'access_token':
					this.hasValidAccessToken = this.accessTokenExpiration > Date.now();
					return this.hasValidAccessToken;

				case 'webapi_key':
					this.hasValidWebApiKey = /^[0-9a-f]{32}$/i.test(this.userData[field]);
					return this.hasValidWebApiKey;

				case 'steamid':
					return /^[0-9]{17}$/.test(this.userData[field]);
			}

			return false;
		},
		renderUri(methodName: string, method: ApiMethod): string {
			let host = 'https://api.steampowered.com/';

			if (method._type === 'publisher_only') {
				host = 'https://partner.steam-api.com/';
			}

			return `${host}${this.currentInterface}/${methodName}/v${method.version}/`;
		},
		renderApiKey(): string {
			const parameters = new URLSearchParams();

			if (this.hasValidAccessToken) {
				parameters.set('access_token', this.userData.access_token);
			} else if (this.hasValidWebApiKey) {
				parameters.set('key', this.userData.webapi_key);
			}

			return parameters.toString();
		},
		renderParameters(method: ApiMethod): string {
			const parameters = new URLSearchParams();

			if (this.userData.format !== 'json') {
				parameters.set('format', this.userData.format);
			}

			let hasArrays = false;
			const inputJson = {} as any;

			for (const parameter of method.parameters) {
				if (parameter.extra) {
					const arr = this.getInnerParameters(parameter);

					if (Object.keys(arr).length > 0) {
						hasArrays = true;

						if (parameter.type?.endsWith('[]')) {
							const paramName = parameter.name.substring(0, parameter.name.length - 3);

							if (!Object.hasOwn(inputJson, paramName)) {
								inputJson[paramName] = [];
							}

							inputJson[paramName].push(arr);
						} else {
							inputJson[parameter.name] = arr;
						}
					} else if (parameter._value) {
						parameters.set(parameter.name, parameter._value);
					}

					continue;
				}

				if (!parameter._value && !parameter.manuallyToggled) {
					continue;
				}

				parameters.set(parameter.name, parameter._value ?? '');
			}

			if (hasArrays) {
				method.hasArrays = true;
				parameters.set('input_json', JSON.stringify(inputJson));
			}

			const str = parameters.toString();

			if (str.length === 0) {
				return '';
			}

			if (this.uriDelimeterBeforeKey) {
				return `&${str}`;
			}

			return `?${str}`;
		},
		getInnerParameters(parameterParent: ApiMethodParameter) {
			const arr = {} as any;

			for (const parameter of parameterParent.extra!) {
				if (parameter.extra) {
					const result = this.getInnerParameters(parameter);

					if (Object.keys(result).length > 0) {
						if (parameter.type?.endsWith('[]')) {
							const paramName = parameter.name.substring(0, parameter.name.length - 3);

							if (!Object.hasOwn(arr, paramName)) {
								arr[paramName] = [];
							}

							arr[paramName].push(result);
						} else {
							arr[parameter.name] = result;
						}
					}

					continue;
				}

				if (!parameter._value && !parameter.manuallyToggled) {
					continue;
				}

				if (parameter.type?.endsWith('[]')) {
					const paramName = parameter.name.substring(0, parameter.name.length - 3);

					if (!Object.hasOwn(arr, paramName)) {
						arr[paramName] = [];
					}

					arr[paramName].push(parameter._value || '');
				} else {
					arr[parameter.name] = parameter._value || '';
				}
			}

			return arr;
		},
		useThisMethod(event: SubmitEvent, method: ApiMethod): void {
			const form = event.target as HTMLFormElement;

			if (method.hasArrays) {
				event.preventDefault();

				if (method.httpmethod === 'POST') {
					alert('Executing POST requests with input_json is not yet supported.');
					return;
				}

				const url = [form.action, this.uriDelimeterBeforeKey, this.renderApiKey(), this.renderParameters(method)].join(
					'',
				);

				try {
					window.open(url, '_blank');
				} catch {
					alert('Failed to open window');
				}

				return;
			}

			if (
				method.httpmethod === 'POST' &&
				!confirm(
					'Executing POST requests could be potentially disastrous.\n\n' +
						'Author is not responsible for any damage done.\n\n' +
						'Are you sure you want to continue?',
				)
			) {
				event.preventDefault();
			}

			for (const field of form.elements) {
				if (!(field instanceof HTMLInputElement)) {
					continue;
				}

				if (!field.value && !field.disabled && field.tagName === 'INPUT') {
					field.disabled = true;

					setTimeout(() => {
						field.disabled = false;
					}, 0);
				}
			}
		},
		addParamArray(method: ApiMethod, parameter: ApiMethodParameter): void {
			if (!parameter._counter) {
				parameter._counter = 1;
			} else {
				parameter._counter++;
			}

			const newParameter: ApiMethodParameter = {
				name: `${parameter.name.substring(0, parameter.name.length - 3)}[${parameter._counter}]`,
				type: parameter.type,
				optional: true,
			};

			if (parameter.extra) {
				newParameter.extra = [];

				for (const parameter2 of parameter.extra!) {
					newParameter.extra.push({
						name: parameter2.name,
						type: parameter2.type,
						optional: true,
					});
				}
			}

			const parameterIndex = method.parameters.findIndex((param) => param.name === parameter.name);
			method.parameters.splice(parameterIndex + parameter._counter, 0, newParameter);
		},
		async scrollInterfaceIntoView(): Promise<void> {
			const appid = this.groupsMap.get(this.currentInterface) ?? 0;
			const group = this.groupsData.get(appid);

			if (group && !group.open) {
				group.open = true;
			}

			await this.$nextTick();

			const element = document.querySelector(`.interface-list a[href="/${this.currentInterface}"]`);

			if (element instanceof HTMLElement) {
				element.scrollIntoView();
			}
		},
		copyUrl(event: MouseEvent): void {
			const button = event.target as Element;
			const element = button.closest('.url-display')!.querySelector('.url-text')!;

			navigator.clipboard.writeText(element.textContent || '').then(
				() => {
					button.classList.add('is-copied');

					setTimeout(() => button.classList.remove('is-copied'), 500);
				},
				() => {
					// write fail
				},
			);
		},
		favoriteMethod(method: ApiMethod, methodName: string): void {
			const name = `${this.currentInterface}/${methodName}`;

			method.isFavorite = !method.isFavorite;

			if (method.isFavorite) {
				this.userData.favorites.add(name);
			} else {
				this.userData.favorites.delete(name);
			}

			localStorage.setItem('favorites', JSON.stringify([...this.userData.favorites]));
		},
		async navigateSidebar(direction: number): Promise<void> {
			const entries = Object.entries(this.filteredInterfaces);
			const index = entries.findIndex((x) => x[0] === this.currentInterface) + direction;
			const size = entries.length;
			const [interfaceName] = entries[((index % size) + size) % size];

			this.setInterface(interfaceName);
			this.scrollInterfaceIntoView();

			await this.$nextTick();

			const input = this.sidebarOpen
				? this.sidebar?.querySelector<HTMLInputElement>('.search-input')
				: this.inputSearch;
			input?.focus();
		},
		async focusApiKey(): Promise<void> {
			this.currentFilter = '';
			this.setInterface('');

			await this.$nextTick();

			const element = this.hasValidAccessToken ? this.inputAccessToken : this.inputApiKey;

			if (element) {
				element.focus();
			}
		},
		onSearchInput(e: Event) {
			requestAnimationFrame(() => {
				this.currentFilter = (e.target as HTMLInputElement).value;
			});
		},
		bindGlobalKeybind() {
			document.addEventListener('keydown', (e: KeyboardEvent) => {
				if (e.ctrlKey || e.metaKey) {
					return;
				}

				if (e.key === 'Escape' && this.sidebarOpen) {
					e.preventDefault();
					this.closeSidebar();
					return;
				}

				const target = e.target as HTMLElement;

				if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(target.tagName)) {
					return;
				}

				if (e.key === '/' || e.key === 's') {
					e.preventDefault();
					this.inputSearch?.focus();
				}
			});
		},
		toggleSidebar(): void {
			if (this.sidebarOpen) {
				this.closeSidebar();
			} else {
				this.sidebarOpen = true;
				document.body.classList.add('sidebar-overlay-open');
				this.$nextTick(this.scrollInterfaceIntoView);
			}
		},
		closeSidebar(): void {
			this.sidebarOpen = false;
			document.body.classList.remove('sidebar-overlay-open');
		},
	},
});
