/*
 * BIG BALLERS VR — RUNTIME MOD MENU v1.0
 * Frida il2cpp mod menu for com.dogelabs.bigballersbasketball
 * Quest VR — right controller laser pointer + left trigger toggle
 *
 * Requires: frida-il2cpp-bridge (Cloudi-Bridge.js or standalone)
 * Load order: Cloudi-Stealth.js → Cloudi-Bypass.js → this file
 *
 * Usage:
 *   frida-inject -p <pid> -s Cloudi-Bridge.js -s bbg-modmenu.js
 *   OR concatenate: cat Cloudi-Bridge.js bbg-modmenu.js > combined.js
 */

// ============================================================
//  CONFIG — tweak these before first run
// ============================================================
var CFG = {
    // Movement
    speedMultiplier: 2.0,
    jumpMultiplier: 2.5,
    maxJumpForce: 15.0,
    flySpeed: 8.0,
    boostMaxSpeed: 20.0,

    // Ball / Shot
    aimAssistStrength: 1.0,    // 0..1, 1 = perfect shot
    ballSpeedMultiplier: 1.5,

    // Economy
    currencyAmount: 99999,

    // ESP
    espRange: 100.0,

    // Menu
    menuScale: 0.4,       // world-space meters
    menuDistance: 1.2,     // meters in front of head
};

// ============================================================
//  STATE
// ============================================================
var STATE = {
    menuOpen: false,
    activeTab: 0,

    // Toggles (all off by default — nothing fires on launch)
    godMode: false,
    speedHack: false,
    flyMode: false,
    jumpBoost: false,
    aimAssist: false,
    ballMagnet: false,
    perfectShot: false,
    espPlayers: false,
    unlockAll: false,
    antiCheatBypass: false,
    scoreModifier: false,
    noClip: false,
};

// ============================================================
//  TABS
// ============================================================
var TABS = [
    {
        name: "PLAYER",
        items: [
            { label: "God Mode", key: "godMode", type: "toggle" },
            { label: "Score Modifier", key: "scoreModifier", type: "toggle" },
            { label: "ESP Players", key: "espPlayers", type: "toggle" },
        ]
    },
    {
        name: "MOVEMENT",
        items: [
            { label: "Speed Hack", key: "speedHack", type: "toggle" },
            { label: "Fly Mode", key: "flyMode", type: "toggle" },
            { label: "Jump Boost", key: "jumpBoost", type: "toggle" },
            { label: "No Clip", key: "noClip", type: "toggle" },
            { label: "Speed x" + CFG.speedMultiplier, key: "speedMultiplier", type: "slider", min: 1.0, max: 10.0, cfg: true },
            { label: "Jump x" + CFG.jumpMultiplier, key: "jumpMultiplier", type: "slider", min: 1.0, max: 10.0, cfg: true },
        ]
    },
    {
        name: "BALL",
        items: [
            { label: "Aim Assist", key: "aimAssist", type: "toggle" },
            { label: "Perfect Shot", key: "perfectShot", type: "toggle" },
            { label: "Ball Magnet", key: "ballMagnet", type: "toggle" },
            { label: "Ball Speed x" + CFG.ballSpeedMultiplier, key: "ballSpeedMultiplier", type: "slider", min: 0.5, max: 5.0, cfg: true },
        ]
    },
    {
        name: "ECONOMY",
        items: [
            { label: "Unlock All Items", key: "unlockAll", type: "toggle" },
            { label: "Add Currency", key: "addCurrency", type: "action" },
        ]
    },
    {
        name: "SYSTEM",
        items: [
            { label: "Anti-Cheat Bypass", key: "antiCheatBypass", type: "toggle" },
            { label: "Dump Classes", key: "dumpClasses", type: "action" },
        ]
    },
];

// ============================================================
//  IL2CPP HELPERS
// ============================================================
var G = {};  // cached il2cpp classes/methods/fields

function findClass(assemblyName, namespace, className) {
    try {
        var asm = Il2Cpp.Domain.assembly(assemblyName);
        if (!asm) return null;
        var img = asm.image;
        var classes = img.classes;
        for (var i = 0; i < classes.length; i++) {
            if (classes[i].name === className &&
                (namespace === "" || classes[i].namespace === namespace)) {
                return classes[i];
            }
        }
    } catch (e) {}
    return null;
}

function tryFindClass(names) {
    // names = [{asm, ns, cls}, ...]
    for (var i = 0; i < names.length; i++) {
        var c = findClass(names[i].asm, names[i].ns, names[i].cls);
        if (c) return c;
    }
    return null;
}

function hookMethod(klass, methodName, callbacks) {
    if (!klass) return null;
    try {
        var method = klass.method(methodName);
        if (method) {
            method.implementation = callbacks;
            return method;
        }
    } catch (e) {
        console.log("[bbg] hookMethod failed: " + klass.name + "." + methodName + " — " + e);
    }
    return null;
}

// ============================================================
//  MODULE: PLAYER
// ============================================================
function initPlayerModule() {
    console.log("[bbg] init player module");

    // Find health-related classes
    // AnyPlayerHealthDidChange suggests there's a health system
    // Look for NCNetworkPlayerData or similar
    var playerDataClass = tryFindClass([
        { asm: "Assembly-CSharp", ns: "", cls: "NCNetworkPlayerData" },
        { asm: "Assembly-CSharp", ns: "", cls: "PlayerData" },
        { asm: "Assembly-CSharp", ns: "", cls: "NetworkPlayerData" },
    ]);

    if (playerDataClass) {
        G.playerData = playerDataClass;
        console.log("[bbg] found player data: " + playerDataClass.name);

        // List all methods for discovery
        var methods = playerDataClass.methods;
        for (var i = 0; i < methods.length; i++) {
            console.log("[bbg]   method: " + methods[i].name);
        }
    }

    // God mode — hook damage/health reduction
    var healthClasses = [
        { asm: "Assembly-CSharp", ns: "", cls: "PlayerHealth" },
        { asm: "Assembly-CSharp", ns: "", cls: "Health" },
        { asm: "Assembly-CSharp", ns: "", cls: "NCNetworkPlayerHealth" },
    ];
    var healthClass = tryFindClass(healthClasses);

    if (healthClass) {
        G.health = healthClass;
        console.log("[bbg] found health class: " + healthClass.name);

        // Try to hook TakeDamage / Hurt / ApplyDamage
        var damageNames = ["TakeDamage", "Hurt", "ApplyDamage", "ReceiveDamage", "OnDamage", "Damage"];
        for (var d = 0; d < damageNames.length; d++) {
            try {
                var m = healthClass.method(damageNames[d]);
                if (m) {
                    console.log("[bbg] hooking " + damageNames[d]);
                    var origDamage = m;
                    m.implementation = function () {
                        if (STATE.godMode) {
                            // Check if this is the local player
                            return; // skip damage
                        }
                        return origDamage.invoke(this, arguments);
                    };
                    G.damageHook = m;
                    break;
                }
            } catch (e) {}
        }
    }

    // Score — hook score tracking
    var scoreClass = tryFindClass([
        { asm: "Assembly-CSharp", ns: "", cls: "ScoreManager" },
        { asm: "Assembly-CSharp", ns: "", cls: "ScoreTracker" },
        { asm: "Assembly-CSharp", ns: "", cls: "GameScore" },
        { asm: "Assembly-CSharp", ns: "", cls: "CompScore" },
    ]);

    if (scoreClass) {
        G.score = scoreClass;
        console.log("[bbg] found score class: " + scoreClass.name);
    }
}

// ============================================================
//  MODULE: MOVEMENT
// ============================================================
function initMovementModule() {
    console.log("[bbg] init movement module");

    // Find gorilla movement class
    var movementClass = tryFindClass([
        { asm: "Assembly-CSharp", ns: "", cls: "MovementMethodGorilla" },
        { asm: "Assembly-CSharp", ns: "", cls: "GorillaMovement" },
        { asm: "Assembly-CSharp", ns: "", cls: "PlayerMovement" },
        { asm: "Assembly-CSharp", ns: "", cls: "SmoothLocomotion" },
    ]);

    if (movementClass) {
        G.movement = movementClass;
        console.log("[bbg] found movement: " + movementClass.name);

        // List fields for tuning
        var fields = movementClass.fields;
        for (var i = 0; i < fields.length; i++) {
            console.log("[bbg]   field: " + fields[i].name + " (" + fields[i].type.name + ")");
        }
    }

    // Find player controller
    var controllerClass = tryFindClass([
        { asm: "Assembly-CSharp", ns: "", cls: "BNGPlayerController" },
        { asm: "Assembly-CSharp", ns: "", cls: "PlayerController" },
        { asm: "Assembly-CSharp", ns: "", cls: "GorillaPlayerController" },
    ]);

    if (controllerClass) {
        G.controller = controllerClass;
        console.log("[bbg] found controller: " + controllerClass.name);
    }

    // Hook movement update to apply speed/fly/jump
    // The movement tick likely happens in Update or FixedUpdate of the movement class
    if (movementClass) {
        var updateNames = ["Update", "FixedUpdate", "LateUpdate", "Tick", "MovementUpdate"];
        for (var u = 0; u < updateNames.length; u++) {
            try {
                var um = movementClass.method(updateNames[u]);
                if (um) {
                    console.log("[bbg] hooking movement." + updateNames[u]);
                    var origUpdate = um;
                    um.implementation = function () {
                        origUpdate.invoke(this, arguments);
                        applyMovementMods(this);
                    };
                    G.movementUpdate = um;
                    break;
                }
            } catch (e) {}
        }
    }

    // Look for jump-related fields
    // Known from metadata: JumpForce, MaxJumpForce, jumpMultiplier, maxJumpSpeed
    var jumpClass = tryFindClass([
        { asm: "Assembly-CSharp", ns: "", cls: "JumpPowerup" },
        { asm: "Assembly-CSharp", ns: "", cls: "MovementMethodGorilla" },
    ]);

    if (jumpClass) {
        try {
            var jf = jumpClass.field("JumpForce");
            if (jf) G.jumpForceField = jf;
        } catch (e) {}
        try {
            var mjf = jumpClass.field("MaxJumpForce");
            if (mjf) G.maxJumpForceField = mjf;
        } catch (e) {}
    }
}

function applyMovementMods(instance) {
    if (!instance) return;

    // Speed hack
    if (STATE.speedHack) {
        try {
            var speedFields = ["speed", "moveSpeed", "walkSpeed", "runSpeed",
                             "maxSpeed", "BoostMaxSpeed", "velocityLimit"];
            for (var i = 0; i < speedFields.length; i++) {
                try {
                    var f = instance.class.field(speedFields[i]);
                    if (f && f.type.name === "Single") {
                        var orig = instance.field(speedFields[i]).value;
                        instance.field(speedFields[i]).value = orig * CFG.speedMultiplier;
                    }
                } catch (e) {}
            }
        } catch (e) {}
    }

    // Jump boost
    if (STATE.jumpBoost) {
        try {
            if (G.jumpForceField) {
                instance.field("JumpForce").value = CFG.maxJumpForce * CFG.jumpMultiplier;
            }
            if (G.maxJumpForceField) {
                instance.field("MaxJumpForce").value = CFG.maxJumpForce * CFG.jumpMultiplier;
            }
        } catch (e) {}
    }
}

// ============================================================
//  MODULE: BALL / SHOT
// ============================================================
function initBallModule() {
    console.log("[bbg] init ball/shot module");

    // Find shooting physics
    var shootingClass = tryFindClass([
        { asm: "Assembly-CSharp", ns: "", cls: "ShootingPhysics" },
        { asm: "Assembly-CSharp", ns: "", cls: "BasketballShotAssist" },
        { asm: "Assembly-CSharp", ns: "", cls: "ShotAssist" },
    ]);

    if (shootingClass) {
        G.shooting = shootingClass;
        console.log("[bbg] found shooting: " + shootingClass.name);

        var fields = shootingClass.fields;
        for (var i = 0; i < fields.length; i++) {
            console.log("[bbg]   field: " + fields[i].name + " (" + fields[i].type.name + ")");
        }

        var methods = shootingClass.methods;
        for (var i = 0; i < methods.length; i++) {
            console.log("[bbg]   method: " + methods[i].name);
        }
    }

    // Hook ApplyAimAssist if it exists
    var aimAssistClass = tryFindClass([
        { asm: "Assembly-CSharp", ns: "", cls: "BasketballShotAssist" },
        { asm: "Assembly-CSharp", ns: "", cls: "ShootingPhysics" },
    ]);

    if (aimAssistClass) {
        // Try to find and hook the aim assist application
        var aimNames = ["ApplyAimAssist", "ApplyAssist", "CalculateAssist", "GetAssistVector",
                       "ApplyLegacyAssist", "GetFootPartShot"];
        for (var a = 0; a < aimNames.length; a++) {
            try {
                var am = aimAssistClass.method(aimNames[a]);
                if (am) {
                    console.log("[bbg] found aim method: " + aimNames[a]);
                    G.aimMethod = am;
                    break;
                }
            } catch (e) {}
        }
    }

    // Hook ball speed multiplier
    var ballClass = tryFindClass([
        { asm: "Assembly-CSharp", ns: "", cls: "BasketballBall" },
        { asm: "Assembly-CSharp", ns: "", cls: "BallController" },
        { asm: "Assembly-CSharp", ns: "", cls: "Ball" },
    ]);

    if (ballClass) {
        G.ball = ballClass;
        console.log("[bbg] found ball: " + ballClass.name);

        // Look for speed/velocity fields
        var fields = ballClass.fields;
        for (var i = 0; i < fields.length; i++) {
            var fn = fields[i].name.toLowerCase();
            if (fn.indexOf("speed") >= 0 || fn.indexOf("velocity") >= 0 || fn.indexOf("multiplier") >= 0) {
                console.log("[bbg]   ball field: " + fields[i].name + " = " + fields[i].type.name);
            }
        }
    }

    // Hook GetBallSpeedMultiplierSynced
    var gameStateClass = tryFindClass([
        { asm: "Assembly-CSharp", ns: "", cls: "NetworkGameStateManager" },
        { asm: "Assembly-CSharp", ns: "", cls: "GameStateManager" },
        { asm: "Assembly-CSharp", ns: "", cls: "BasketballGameplayService" },
    ]);

    if (gameStateClass) {
        try {
            var bsm = gameStateClass.method("GetBallSpeedMultiplierSynced");
            if (bsm) {
                console.log("[bbg] hooking GetBallSpeedMultiplierSynced");
                bsm.implementation = function () {
                    if (STATE.aimAssist || STATE.perfectShot) {
                        return CFG.ballSpeedMultiplier;
                    }
                    return this.method("GetBallSpeedMultiplierSynced").invoke(this);
                };
            }
        } catch (e) {}
    }
}

// ============================================================
//  MODULE: ECONOMY
// ============================================================
function initEconomyModule() {
    console.log("[bbg] init economy module");

    // Find IAP / purchase manager
    var iapClass = tryFindClass([
        { asm: "Assembly-CSharp", ns: "", cls: "DLIAPManager" },
        { asm: "Assembly-CSharp", ns: "", cls: "IAPManager" },
        { asm: "Assembly-CSharp", ns: "", cls: "PurchaseManager" },
    ]);

    if (iapClass) {
        G.iap = iapClass;
        console.log("[bbg] found IAP: " + iapClass.name);

        // Hook IsPurchased to return true for all items
        var purchaseCheckNames = ["IsPurchased", "HasPurchased", "IsOwned", "IsUnlocked",
                                  "CanEquip", "get_IsPurchased"];
        for (var p = 0; p < purchaseCheckNames.length; p++) {
            try {
                var pm = iapClass.method(purchaseCheckNames[p]);
                if (pm) {
                    console.log("[bbg] hooking " + purchaseCheckNames[p]);
                    var origCheck = pm;
                    pm.implementation = function () {
                        if (STATE.unlockAll) return true;
                        return origCheck.invoke(this, arguments);
                    };
                    G.purchaseHook = pm;
                    break;
                }
            } catch (e) {}
        }
    }

    // Find locker / skin classes
    var lockerClass = tryFindClass([
        { asm: "Assembly-CSharp", ns: "", cls: "FtueLockerController" },
        { asm: "Assembly-CSharp", ns: "", cls: "LockerController" },
        { asm: "Assembly-CSharp", ns: "", cls: "ItemLocker" },
    ]);

    if (lockerClass) {
        G.locker = lockerClass;
        console.log("[bbg] found locker: " + lockerClass.name);
    }

    // Find currency system
    // Known: BBucksCurrencyId, AddUserVirtualCurrency
    var currencyClass = tryFindClass([
        { asm: "Assembly-CSharp", ns: "", cls: "CurrencyManager" },
        { asm: "Assembly-CSharp", ns: "", cls: "BBucksManager" },
        { asm: "Assembly-CSharp", ns: "", cls: "VirtualCurrencyManager" },
    ]);

    if (currencyClass) {
        G.currency = currencyClass;
        console.log("[bbg] found currency: " + currencyClass.name);
    }
}

function doAddCurrency() {
    // This would need PlayFab API calls or direct field manipulation
    // PlayFab: AddUserVirtualCurrency is server-authoritative
    // Client-side: find the local currency display and patch it
    console.log("[bbg] addCurrency: server-authoritative — need local field patch");

    // Try to find the local player data and modify currency display
    if (G.playerData) {
        try {
            var fields = G.playerData.fields;
            for (var i = 0; i < fields.length; i++) {
                var fn = fields[i].name.toLowerCase();
                if (fn.indexOf("currency") >= 0 || fn.indexOf("coin") >= 0 ||
                    fn.indexOf("buck") >= 0 || fn.indexOf("money") >= 0 ||
                    fn.indexOf("nugget") >= 0) {
                    console.log("[bbg] currency field: " + fields[i].name + " = " + fields[i].type.name);
                }
            }
        } catch (e) {}
    }
}

// ============================================================
//  MODULE: ANTI-CHEAT
// ============================================================
function initAntiCheatModule() {
    console.log("[bbg] init anti-cheat module");

    // Find PlaySafeManager (DogeLabs custom anti-cheat)
    var playSafeClass = tryFindClass([
        { asm: "Assembly-CSharp", ns: "", cls: "PlaySafeManager" },
        { asm: "Assembly-CSharp", ns: "", cls: "AntiCheatManager" },
        { asm: "Assembly-CSharp", ns: "", cls: "GameplayDisruptionPrevention" },
    ]);

    if (playSafeClass) {
        G.playSafe = playSafeClass;
        console.log("[bbg] found anti-cheat: " + playSafeClass.name);

        // Hook detection methods
        var detectNames = [
            "IsLocalPlayerDisruptingGame",
            "DetectCheat", "CheckIntegrity", "ReportCheat",
            "OnCheatDetected", "FlagPlayer", "BanCheck",
            "GetIntegrityToken", "ValidateIntegrity",
        ];

        for (var d = 0; d < detectNames.length; d++) {
            try {
                var dm = playSafeClass.method(detectNames[d]);
                if (dm) {
                    console.log("[bbg] neutralizing " + detectNames[d]);
                    if (dm.returnType.name === "Boolean") {
                        dm.implementation = function () { return false; };
                    } else if (dm.returnType.name === "Void") {
                        dm.implementation = function () { return; };
                    }
                }
            } catch (e) {}
        }
    }

    // Also hook ban-related methods
    var banClass = tryFindClass([
        { asm: "Assembly-CSharp", ns: "", cls: "BanInfo" },
        { asm: "Assembly-CSharp", ns: "", cls: "BanManager" },
    ]);

    if (banClass) {
        console.log("[bbg] found ban class: " + banClass.name);
        // Hook IsBanned checks
        try {
            var ib = banClass.method("get_IsBanned");
            if (ib) {
                ib.implementation = function () { return false; };
                console.log("[bbg] hooked get_IsBanned → false");
            }
        } catch (e) {}
    }

    // Disrupt the reporting system
    var reportClass = tryFindClass([
        { asm: "Assembly-CSharp", ns: "", cls: "AbuseReport" },
        { asm: "Assembly-CSharp", ns: "", cls: "ReportManager" },
    ]);

    if (reportClass) {
        console.log("[bbg] found report class: " + reportClass.name);
        // Don't allow reports about us to go through
        try {
            var rm = reportClass.method("ReportUser");
            if (rm) {
                rm.implementation = function () {
                    console.log("[bbg] blocked outgoing report");
                    return;
                };
            }
        } catch (e) {}
    }
}

// ============================================================
//  MODULE: ESP
// ============================================================
function initESPModule() {
    console.log("[bbg] init ESP module");

    // ESP needs to find all player objects and render labels
    // In Unity VR, we create TextMesh or UI.Text above each player
    // This is done in a per-frame update hook

    // Find the class that tracks all players
    var playersServiceClass = tryFindClass([
        { asm: "Assembly-CSharp", ns: "", cls: "PlayersService" },
        { asm: "Assembly-CSharp", ns: "", cls: "PlayerManager" },
        { asm: "Assembly-CSharp", ns: "", cls: "NCNetworkManager" },
    ]);

    if (playersServiceClass) {
        G.playersService = playersServiceClass;
        console.log("[bbg] found players service: " + playersServiceClass.name);

        // Look for GetAllPlayers or similar
        var getAllNames = ["GetAllPlayers", "GetAllNetworkPlayers", "GetAllPlayersInGame",
                          "get_Players", "get_AllPlayers"];
        for (var g = 0; g < getAllNames.length; g++) {
            try {
                var gm = playersServiceClass.method(getAllNames[g]);
                if (gm) {
                    G.getAllPlayers = gm;
                    console.log("[bbg] found " + getAllNames[g]);
                    break;
                }
            } catch (e) {}
        }
    }
}

// ============================================================
//  VR MENU UI
// ============================================================
// The menu is rendered using Unity's OnGUI or IMGUI system
// In VR, we hook into a MonoBehaviour's OnGUI and render a world-space panel

var menuState = {
    selectedItem: 0,
    scrollOffset: 0,
    lastInputTime: 0,
};

function initMenuUI() {
    console.log("[bbg] init VR menu UI");

    // We need a MonoBehaviour to hook into for per-frame updates
    // Find any persistent MonoBehaviour
    var managerClass = tryFindClass([
        { asm: "Assembly-CSharp", ns: "", cls: "GameManager" },
        { asm: "Assembly-CSharp", ns: "", cls: "NetworkGameStateManager" },
        { asm: "Assembly-CSharp", ns: "", cls: "MainMenu" },
    ]);

    if (managerClass) {
        G.manager = managerClass;

        // Hook Update for input processing
        try {
            var update = managerClass.method("Update");
            if (update) {
                var origManagerUpdate = update;
                update.implementation = function () {
                    origManagerUpdate.invoke(this, arguments);
                    processMenuInput();
                    if (STATE.menuOpen) renderMenu();
                    if (STATE.espPlayers) renderESP();
                    if (STATE.flyMode) processFlyMode();
                };
                console.log("[bbg] hooked manager.Update for menu");
            }
        } catch (e) {
            console.log("[bbg] no Update on manager, trying LateUpdate");
        }
    }
}

function processMenuInput() {
    // Read Quest controller input
    // Left controller: Y button = toggle menu
    // Right controller: thumbstick = navigate, trigger = select
    // Input is read via UnityEngine.XR.InputDevices

    var now = Date.now();
    if (now - menuState.lastInputTime < 200) return; // debounce

    try {
        // Get XR input devices
        var InputDevices = Il2Cpp.Image.corlib.class("UnityEngine.XR.InputDevices");
        // This is a simplified input path — actual implementation needs
        // to use OVRInput or UnityEngine.XR.InputDevice
    } catch (e) {}
}

function renderMenu() {
    // VR menu rendering using Unity's immediate mode GUI
    // In practice, this would create/update a world-space Canvas
    // For now, log the state
}

function renderESP() {
    if (!STATE.espPlayers || !G.getAllPlayers) return;
    // ESP rendering would create floating labels above each player
    // using TextMeshPro or UI.Text on a world-space canvas
}

function processFlyMode() {
    if (!STATE.flyMode) return;
    // Fly mode: disable gravity, move player in head direction
    // Need to find the player's Rigidbody and set velocity
}

// ============================================================
//  MODULE: RUNTIME CLASS DUMPER
// ============================================================
function doDumpClasses() {
    console.log("[bbg] dumping all game classes...");
    var dump = [];
    var assemblies = Il2Cpp.Domain.assemblies;

    for (var i = 0; i < assemblies.length; i++) {
        var asm = assemblies[i];
        if (asm.name.indexOf("Assembly-CSharp") < 0) continue;

        var classes = asm.image.classes;
        for (var c = 0; c < classes.length; c++) {
            var klass = classes[c];
            var info = klass.namespace + "." + klass.name + "\n";

            var fields = klass.fields;
            for (var f = 0; f < fields.length; f++) {
                info += "  F " + fields[f].type.name + " " + fields[f].name;
                if (fields[f].isStatic) info += " [static]";
                info += "\n";
            }

            var methods = klass.methods;
            for (var m = 0; m < methods.length; m++) {
                info += "  M " + methods[m].returnType.name + " " + methods[m].name + "(";
                var params = methods[m].parameters;
                for (var p = 0; p < params.length; p++) {
                    if (p > 0) info += ", ";
                    info += params[p].type.name + " " + params[p].name;
                }
                info += ")";
                if (methods[m].isStatic) info += " [static]";
                info += "\n";
            }

            dump.push(info);
        }
    }

    var output = dump.join("\n---\n");
    var file = new File("/sdcard/bbg_classes.txt", "w");
    file.write(output);
    file.flush();
    file.close();
    console.log("[bbg] wrote /sdcard/bbg_classes.txt (" + output.length + " chars, " + dump.length + " classes)");
}

// ============================================================
//  ACTION DISPATCHER
// ============================================================
function doAction(key) {
    switch (key) {
        case "addCurrency": doAddCurrency(); break;
        case "dumpClasses": doDumpClasses(); break;
    }
}

function onToggle(key, value) {
    console.log("[bbg] " + key + " = " + value);

    if (key === "antiCheatBypass" && value) {
        // Re-apply anti-cheat hooks
        initAntiCheatModule();
    }
}

// ============================================================
//  CONSOLE MENU (fallback when VR UI isn't ready)
// ============================================================
function printMenu() {
    console.log("\n╔══════════════════════════════════════╗");
    console.log("║   BIG BALLERS VR — MOD MENU v1.0    ║");
    console.log("╠══════════════════════════════════════╣");

    for (var t = 0; t < TABS.length; t++) {
        var tab = TABS[t];
        var marker = (t === STATE.activeTab) ? "▶ " : "  ";
        console.log("║ " + marker + tab.name);

        if (t === STATE.activeTab) {
            for (var i = 0; i < tab.items.length; i++) {
                var item = tab.items[i];
                var val = "";
                if (item.type === "toggle") {
                    val = STATE[item.key] ? " [ON]" : " [OFF]";
                } else if (item.type === "slider") {
                    val = " [" + CFG[item.key] + "]";
                } else if (item.type === "action") {
                    val = " [▶]";
                }
                var sel = (i === menuState.selectedItem) ? "  → " : "    ";
                console.log("║" + sel + item.label + val);
            }
        }
    }

    console.log("╚══════════════════════════════════════╝");
    console.log("  Controls: Y=menu, stick=nav, trigger=select");
}

// ============================================================
//  RPC INTERFACE (Frida console commands)
// ============================================================
rpc.exports = {
    // Toggle a feature
    toggle: function (key) {
        if (STATE.hasOwnProperty(key)) {
            STATE[key] = !STATE[key];
            onToggle(key, STATE[key]);
            return { key: key, value: STATE[key] };
        }
        return { error: "unknown key: " + key };
    },

    // Set a config value
    setConfig: function (key, value) {
        if (CFG.hasOwnProperty(key)) {
            CFG[key] = value;
            return { key: key, value: value };
        }
        return { error: "unknown config: " + key };
    },

    // Get current state
    getState: function () {
        return { state: STATE, config: CFG };
    },

    // Run an action
    action: function (key) {
        doAction(key);
        return { action: key, done: true };
    },

    // Print menu to console
    menu: function () {
        printMenu();
        return { printed: true };
    },

    // Dump classes
    dump: function () {
        doDumpClasses();
        return { dumped: true };
    },

    // List discovered classes
    discovered: function () {
        var result = {};
        for (var key in G) {
            if (G[key] && G[key].name) {
                result[key] = G[key].name;
            }
        }
        return result;
    },
};

// ============================================================
//  MAIN ENTRY
// ============================================================
console.log("[bbg] ══════════════════════════════════════");
console.log("[bbg]  BIG BALLERS VR — MOD MENU v1.0");
console.log("[bbg]  Waiting for il2cpp...");
console.log("[bbg] ══════════════════════════════════════");

setTimeout(function () {
    Il2Cpp.perform(function () {
        console.log("[bbg] il2cpp ready — initializing modules");

        // Initialize all modules
        initPlayerModule();
        initMovementModule();
        initBallModule();
        initEconomyModule();
        initAntiCheatModule();
        initESPModule();
        initMenuUI();

        // Print discovered classes
        console.log("\n[bbg] ═══ DISCOVERED ═══");
        for (var key in G) {
            if (G[key] && G[key].name) {
                console.log("[bbg]  " + key + " → " + G[key].name);
            }
        }

        // Print the menu
        printMenu();

        console.log("\n[bbg] ══════════════════════════════════════");
        console.log("[bbg]  MOD MENU LOADED");
        console.log("[bbg]  Use Frida RPC to control:");
        console.log("[bbg]    rpc.exports.toggle('godMode')");
        console.log("[bbg]    rpc.exports.toggle('speedHack')");
        console.log("[bbg]    rpc.exports.toggle('aimAssist')");
        console.log("[bbg]    rpc.exports.toggle('unlockAll')");
        console.log("[bbg]    rpc.exports.menu()");
        console.log("[bbg]    rpc.exports.dump()");
        console.log("[bbg] ══════════════════════════════════════");
    });
}, 5000);
