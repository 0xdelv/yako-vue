/**
 * Yako Vue
 * by Delve Delos Santos Jr.
 * 12-12-26 | under MIT license
 * https://github.com/0xdelv/yako-vue
 */

(() => {

let ROOT;
let CONFIG;
// Manifest is the options used on creating app of Vue.
let MANIFEST;
// Core is the one-and-only instance for setting up Yako.
let CORE;

const E_MESSAGES = {
    DEFAULT: (err) => err ?? "An unknown error has occured.",
    DEP_MISSING: (dep, pref_ver) => `${dep} or its later version is required to be installed. `
        + `${pref_ver ? "Preferred version: " + pref_ver : ""}`,
    ROOT_MISSING: () => `Root element <${DOM_SELECTOR.root}> is missing.`,
    CACHE_DISABLED: () => `Unable to use cache. Caching is disabled.`,
    BUILD_ALREADY_INIT: () => `Unable to produce a build. Core is already initialized.`,
    
    PROPS_PRIORITIZED: (compname, props) => `Conflict on injections and props on component <${compname}>. Props "${props}" will be prioritized over injection.`,
    CACHE_OUTDATED: (compname, local_ver, cached_ver) => `Cached component <${compname}> (${local_ver}) is outdated. The updated version (${cached_ver}) will be used instead.`,
    VERBOSE_ENABLED: () => `Verbose logging is enabled. Warnings are displayed.`
}

function E(e_code, ...args) {
    const error = E_MESSAGES[e_code] ?? E_MESSAGES.DEFAULT;
    const message = error.apply(this, args);
    return new Error("[Yako]: " + message);
}

function W(e_code, ...args) {
    if(CONFIG.verbose != true) return;
    const warn = E_MESSAGES[e_code] ?? E_MESSAGES.DEFAULT;
    const message = warn.apply(this, args);
    console.warn("[Yako]: " + message);
}

const DOM_SELECTOR = {
    $: "body",
    root: "main",
    model: "[model]"
}

function whichDOM(s, as_array) {
    const e = [...document.querySelectorAll(DOM_SELECTOR[s])];
    return e.length > 1 || as_array ? e : e[0];
}

const PREF_VUE_VERSION = "3.5";
function checkDependencies() {
    // Checks only the major and minor version.
    // Patch version is ignored.
    function checkVueVersion() {
        const ver = Number(window.Vue.version
            .split(".").slice(0, 2).join("."));
        if(isNaN(ver)) return;
        return Number(PREF_VUE_VERSION) <= ver;
    }
    
    if(window.Vue?.version == undefined) throw E("DEP_MISSING", "Vue");
    if(!checkVueVersion()) throw E("DEP_MISSING", "Vue", PREF_VUE_VERSION);
    if(window.Reindexed?.version == undefined) throw E("DEP_MISSING", "Reindexed");
}

// Converts a DOM element into a string.
// This is used when producing a build.
function toObject(element, _keys={}) {
    // For obfuscation purposes.
    keys = {
        tag: "T",
        attr: "A",
        children: "C",
        type: "t",
        content: "c",
        ..._keys
    }
    
    const data = {};
    data[keys.tag] = element.tagName.toLowerCase();
    data[keys.attr] = Object.fromEntries(Array.from(element.attributes)
        .map(attr => [attr.name, attr.value]));
    data[keys.children] = Array.from(element.childNodes).map(node => {
        if(node.nodeType === Node.ELEMENT_NODE) {
            return toObject(node, _keys);
        }
        if(node.nodeType === Node.TEXT_NODE) {
            const child = {};
            child[keys.type] = "text";
            child[keys.content] = node.textContent;
            return child;
        }
        return null;
    }).filter(Boolean);
    return data;
}

// Converts an object of DOM into a DOM element.
// This is used to create necessary DOM elements by using a build product
// which then be used by Vue.
// Providing it directly to Vue (its manifest) is complicated as
// some of its data are functions. (Exposing functions as string is BAD)
function toDOM(object, _keys) {
    // For obfuscation purposes.
    keys = {
        tag: "T",
        attr: "A",
        children: "C",
        type: "t",
        content: "c",
        ..._keys
    }
    
    if(object[keys.type] === "text") {
        return document.createTextNode(object[keys.content]);
    }
    
    const element = document.createElement(object[keys.tag]);
    for(const [name, value] of Object.entries(object[keys.attr] || {})) {
        element.setAttribute(name, value);
    }
    for(const child of object[keys.children] || []) {
        element.appendChild(toDOM(child));
    }
    return element;
}

/**
 * Here's a quick glossary:
 * Model. Refers to the raw DOM element or the raw data in regards to pre-initialization.
 * Component. Refers to the polished object that Vue (its manifest) understands.
 */
class Component {
    static createFromDOM(target) {
        const name = target.tagName.toLowerCase();
        const props = target.getAttribute("props")
            ?.split(",").map(y => y.trim()) ?? [];
        
        const u_propsInject = Object.keys(CORE.sharedPayload);
        const propsInject = u_propsInject.filter(k => !props.includes(k));
        if(u_propsInject.length != propsInject.length) {
            // There is a prop on shared payload that shares the same name with the local prop on this model.
            // In this case, use the local prop to avoid error on its rendering.
            W("PROPS_PRIORITIZED", name, u_propsInject.filter(u => !propsInject.includes(u)).join(", "));
        }
        
        const replica = document.createElement(target.getAttribute("model") || "section");
        replica.innerHTML = target.innerHTML;
        
        for(let i = 0; i < target.attributes.length; i++) {
            const { localName, value } = target.attributes.item(i);
            if(localName == "model" || localName == "props") continue;
            replica.setAttribute(localName, value);
        }
        
        const comp = new Component(name, props, replica.outerHTML);
        if(propsInject.length > 0) comp.inject = propsInject;
        comp.origin = target;
        return comp;
    }
    
    static createFromCache({ version, component }) {
        const props = component.props;
        const u_propsInject = Object.keys(CORE.sharedPayload);
        const propsInject = u_propsInject.filter(k => !props.includes(k));
        if(u_propsInject.length != propsInject.length) {
            // There is a prop on shared payload that shares the same name with the local prop on this model.
            // In this case, use the local prop to avoid error on its rendering.
            W("PROPS_PRIORITIZED", name, u_propsInject.filter(u => !propsInject.includes(u)).join(", "));
        }
        
        const comp = new Component(component.name, props, component.template);
        if(propsInject.length > 0) comp.inject = propsInject;
        
        comp.from_cache = true;
        comp.cache_version = version;
        return comp;
    }
    
    constructor(name, props, template) {
        this.name = name;
        this.props = props;
        this.template = template;
    }
}

class Caching {
    static async init() {
        if(CORE.cacheFactory) return;
        CORE.cacheFactory = await Reindexed.open("yakovc:" + CONFIG.name);
    }
    
    static async retrieveModel(model, version) {
        return await CORE.cacheFactory.get("model:" + model);
    }
    
    static async updateModel(model, version, component) {
        const _component = component;
        delete _component.origin;
        
        await CORE.cacheFactory.set("model:" + model, {
            model, version, component: _component
        });
        CORE.triggerEvent("updateModel", model, version, component);
    }
    
    static async enumModels() {
        const a_cache = await CORE.cacheFactory.enum();
        return Object.fromEntries(Object.entries(a_cache)
            .filter(([key]) => key.startsWith("model:")));
    }
    
    static async setCache(key, value) {
        return await CORE.cacheFactory.set(key, value);
    }
}

class CoreFactory {
    sharedPayload = {};
    components = {};
    // Listeners are for internal event handling.
    listeners = new Map();
    // Hooks are for public methods and computation.
    hooks = new Map();
    nodeRefs = new Map();
    isInitialized = false;
    
    triggerEvent(event, ...args) {
        if(!this.listeners.has(event)) return;
        const handler = this.listeners.get(event);
        if(typeof handler == "function") handler.apply(CORE, args);
    }
    
    registerComponent(comp) {
        this.components[comp.name] = comp;
        MANIFEST.components[comp.name] = comp;
        this.triggerEvent("registercomponent", comp);
    }
    
    // To finalize the components, it performs the following:
    // 1. Inject each components the other components (excluding itself) to access them freely.
    // 2. Inject each components the avaiblable methods.
    finalizeComponents() {
        const comps = MANIFEST.components;
        
        for(const name in comps) {
            const all = { ...comps };
            delete all[name];
            
            // Injecting only what the component needs is complicated
            // and requires deeper DOM scanning, so just slap all the components anyway.
            MANIFEST.components[name].components = all;
            MANIFEST.components[name].methods = MANIFEST.methods;
        }
    }
    
    use(key_or_obj, value) {
        if(typeof key_or_obj == "object" && key_or_obj != null) {
            this.sharedPayload = {
                ...this.sharedPayload,
                ...key_or_obj
            }
        } else {
            this.sharedPayload[key_or_obj] = value;
        }
    }
    
    on(hook, callback) {
        if(typeof hook != "string") throw E(0, "Hook name be a string.");
        if(typeof callback != "function") throw E(0, "Callback must be a function.");
        
        this.hooks.set(hook, callback);
        MANIFEST.methods[hook] = callback;
        this.triggerEvent("registerhook", hook, callback);
    }
    
    listen(event, callback) {
        if(typeof event != "string") throw E(0, "Event name must be a string.");
        if(typeof callback != "function") throw E(0, "Callback must be a function.");
        
        this.listeners.set(event, callback);
    }
    
    async build(ver) {
        if(this.isInitialized) throw E("BUILD_ALREADY_INIT");
        let cache, models = whichDOM("model", true);
        let root = whichDOM("root");
        
        if(CONFIG.use_caching) {
            await Caching.init();
            cache = await Caching.enumModels();
        }
        
        return {
            build_version: ver,
            build_name: CONFIG.name,
            models: models.map(toObject),
            root: toObject(root),
            cache: cache ?? {}
        }
    }
    
    async init(payload={}) {
        if(this.isInitialized) throw E("CORE_INITIALIZED");
        if(CONFIG.use_caching) await Caching.init();
        
        const collective_payload = Vue.reactive({ ...this.sharedPayload, ...payload });
        MANIFEST.data = () => {
            return collective_payload;
        }
        
        if(Object.keys(this.sharedPayload).length > 0) {
            // This is for shared payloads.
            // NOT using Vue.computed makes the data unreactive.
            MANIFEST.provide = () => {
                const computed_payload = {};
                for(const k in collective_payload) {
                    computed_payload[k] = Vue.computed(() => collective_payload[k]);
                }
                return computed_payload;
            }
        }
        
        const models = [...document.querySelectorAll("[model]")];
        for(const target of models) {
            const caching_ver = Number(target.getAttribute("cache"));
            let comp = Component.createFromDOM(target);
            target.remove();
            
            // If the model is not cached, just register it.
            if(!caching_ver) {
                this.registerComponent(comp);
                continue;
            }
            
            const model_cached = await Caching.retrieveModel(comp.name, caching_ver);
            if(model_cached?.version !== undefined) {
                if(!CONFIG.use_caching) throw E("CACHE_DISABLED");
                
                if(caching_ver < model_cached.version) {
                    // In this case, the local model is outdated.
                    // The updated, cached model will be used instead.
                    W("CACHE_OUTDATED", comp.name, caching_ver, model_cached.version);
                    comp = Component.createFromCache(model_cached);
                } else {
                    // Otherwise, update the cache.
                    Caching.updateModel(comp.name, caching_ver, comp);
                }
                this.registerComponent(comp);
            } else {
                // If there's no cache, cache it.
                Caching.updateModel(comp.name, caching_ver, comp);
                this.registerComponent(comp);
            }
        }
        
        // This is used for importing cached models
        // without actually implementing it on the DOM locally.
        const impts = (ROOT.getAttribute("import") ?? "").split(",")
            .map(y => y.trim()).filter(y => y.length > 0);
        if(impts.length > 0) {
            const cached_models = await Caching.enumModels();
            for(let model in cached_models) {
                if(impts.includes("*") || impts.includes(model)) {
                    const comp = Component.createFromCache(cached_models[model]);
                    this.registerComponent(comp);
                }
            }
        }
        
        this.finalizeComponents();
        this.isInitialized = true;
        this.MANIFEST = MANIFEST;
        this.APP = Vue.createApp(MANIFEST);
        this.CONTEXT = this.APP.mount(ROOT);
        return this.CONTEXT;
    }
}

// This unpack a build product.
// Models (local and cached) and root element (see DOM_SELECTOR.root)
// are added to the document.
async function unpackBuild({ root, cache, models }) {
    if(!root || !cache || !models) throw E(0, "Invalid build product");
    
    const body = whichDOM("$");
    if(Array.isArray(models)) {
        models.forEach(m => body.appendChild(toDOM(m)));
    }
    if(Object.keys(cache).length > 0 && CONFIG.use_caching) {
        await Caching.init();
        for(const k in cache) {
            await Caching.setCache(k, cache[k]);
        }
    }
    body.appendChild(toDOM(root));
}

function createManifest() {
    const BUILTIN_METHODS = {
        range(n) {
            return Array.from({ length: n }, (_, i) => i);
        },
        noderef(name, target) {
            CORE.nodeRefs.set(name, target);
        }
    }
    
    return {
        components: {},
        mounted() {
            ROOT.setAttribute("mounted", "");
            CORE.triggerEvent("mount");
        },
        methods: BUILTIN_METHODS
    }
}

// Used in the declaration of Yako.
// Yako app are supposed to be initialized and used once to prevent
// third-party access to the active context.
function createDisposableDist(object={}) {
    return {
        version: "1.0",
        is_disposed: true,
        ...object
    }
}

window.Yako = createDisposableDist({
    is_disposed: false,
    async unpack(config={}) {
        CONFIG = {
            name: "Yako App",
            use_caching: true,
            verbose: false,
            ...config
        }
        
        if(CONFIG.verbose) W("VERBOSE_ENABLED");
        checkDependencies();
        
        CORE = new CoreFactory();
        MANIFEST = createManifest();
        
        // Unpack all the provided build objects if there are any.
        // This is usually provided when Yako is used in production.
        if(CONFIG.build) {
            const { build_name, build_version } = CONFIG.build;
            if(CONFIG.verbose) console.info(`[Yako]: Using the build: ${build_name} (version ${build_version})`);
            await unpackBuild(CONFIG.build);
        }
        
        ROOT = whichDOM("root");
        if(ROOT == undefined) throw E("ROOT_MISSING");
        
        window.Yako = createDisposableDist();
        return CORE;
    }
});

})();
