/**
 * 新用户默认初始配装预设（自动生成，可在开发环境点击「保存为初始配置」按钮一键覆盖更新）
 */
export const INITIAL_DAMAGE_CALC_PRESET = {
  "loadout": {
    "Weapon": {
      "slot": "Weapon",
      "gearId": "Twin Lance",
      "e": 4,
      "v": 4,
      "c": 4,
      "x": 1,
      "baseAf": 0,
      "transmuteEffect": 0,
      "transmuteCondition": 0
    },
    "Necklace": {
      "slot": "Necklace",
      "gearId": "Voidwaker Emblem",
      "e": 0,
      "v": 0,
      "c": 0,
      "x": 0,
      "baseAf": 3
    },
    "Gloves": {
      "slot": "Gloves",
      "gearId": "Moonscar Bracer",
      "e": 3,
      "v": 2,
      "c": 2,
      "x": 0,
      "baseAf": 0,
      "stashChaos": false
    },
    "Armor": {
      "slot": "Armor",
      "gearId": "Evervoid Armor",
      "e": 3,
      "v": 2,
      "c": 4,
      "x": 0,
      "baseAf": 0
    },
    "Belt": {
      "slot": "Belt",
      "gearId": "Twisting Belt",
      "e": 0,
      "v": 0,
      "c": 0,
      "x": 0,
      "baseAf": 3
    },
    "Boots": {
      "slot": "Boots",
      "gearId": "Glacial Warboots",
      "e": 4,
      "v": 4,
      "c": 2,
      "x": 2,
      "baseAf": 0,
      "transmuteEffect": 0,
      "transmuteCondition": 0
    }
  },
  "context": {
    "gameMode": "lme",
    "calcMode": "damage",
    "atkBase": 166654,
    "atkFinal": 1507370,
    "equipLevel": 230,
    "revives": [
      40,
      70,
      90
    ]
  },
  "techPreset": "A",
  "techPresetA": {
    "Energy Guidance System": {
      "deployed": true,
      "mode": "Drone Mode",
      "rarity": "Eternal",
      "slots": [
        "Legend",
        "Legend",
        "Legend"
      ],
      "multChips": 2,
      "manualAssist": true,
      "resonance": 1260,
      "overload": 0
    },
    "Antimatter Maintainer": {
      "deployed": true,
      "mode": "Drill Shot Mode",
      "rarity": "Legend",
      "slots": [
        "Legend",
        "Legend",
        "Legend"
      ],
      "multChips": 0,
      "manualAssist": true,
      "resonance": 900,
      "overload": 0
    },
    "Quantum Nanobot": {
      "deployed": true,
      "mode": "Soccer Mode",
      "rarity": "Legend",
      "slots": [
        "Legend",
        "Legend",
        "Legend"
      ],
      "multChips": 2,
      "manualAssist": true,
      "resonance": 1260,
      "overload": 0
    },
    "Phase Driver": {
      "deployed": true,
      "mode": "Lightning Mode",
      "rarity": "Legend",
      "slots": [
        "Legend",
        "Legend",
        "Legend"
      ],
      "multChips": 2,
      "manualAssist": true,
      "resonance": 1260,
      "overload": 0
    },
    "Exo-radicator": {
      "deployed": true,
      "mode": "Laser Mode",
      "rarity": "Legend",
      "slots": [
        "Legend",
        "Legend",
        "Legend"
      ],
      "multChips": 16,
      "manualAssist": true,
      "resonance": 2160,
      "overload": 0
    },
    "Hi-Gravity Pulser": {
      "deployed": true,
      "mode": "Molotov Mode",
      "rarity": "Legend",
      "slots": [
        "Legend",
        "Legend",
        "Legend"
      ],
      "multChips": 16,
      "manualAssist": true,
      "resonance": 2160,
      "overload": 0
    },
    "Energy Diffuser": {
      "deployed": false,
      "mode": "Molotov",
      "rarity": "Legend",
      "slots": [
        "None",
        "None",
        "None"
      ],
      "multChips": 0,
      "manualAssist": false,
      "resonance": 2100,
      "overload": 0
    },
    "Hi-Maintainer": {
      "deployed": false,
      "mode": "Rocket",
      "rarity": "Legend",
      "slots": [
        "None",
        "None",
        "None"
      ],
      "multChips": 0,
      "manualAssist": false,
      "resonance": 0,
      "overload": 0
    },
    "Precision Device": {
      "deployed": false,
      "mode": "Drone",
      "rarity": "Legend",
      "slots": [
        "Legend",
        "Legend",
        "Legend"
      ],
      "multChips": 0,
      "manualAssist": true,
      "resonance": 900,
      "overload": 0
    },
    "Antimatter Generator": {
      "deployed": false,
      "mode": "Drill",
      "rarity": "Legend",
      "slots": [
        "None",
        "None",
        "None"
      ],
      "multChips": 0,
      "manualAssist": false,
      "resonance": 0,
      "overload": 0
    }
  },
  "skills": {
    "21": false,
    "Drone Mode": true,
    "Lightning Mode": true,
    "Laser Mode": true,
    "Molotov Mode": true,
    "Energy Cube": true,
    "HP Bullet": true,
    "Exo Bracer": false,
    "Ammo Thruster": false,
    "HE Fuel": true,
    "Drill Shot Mode": false,
    "Soccer Mode": false,
    "Durian Mode": true,
    "Guardian Mode": false,
    "Molotov": true,
    "Rocket": false,
    "Brick Mode": true
  },
  "techOpt": {
    "enabledForms": {
      "Drone Mode": true,
      "Forcefield Mode": false,
      "Drill Shot Mode": true,
      "Rocket Mode": false,
      "Soccer Mode": true,
      "Durian Mode": false,
      "Lightning Mode": true,
      "Boomerang Mode": false,
      "Guardian Mode": false,
      "Laser Mode": true,
      "Brick Mode": false,
      "Molotov Mode": true
    },
    "limitMode": "basic",
    "bounds": {
      "Drone Mode": {
        "minResonance": 0,
        "maxResonance": 15000,
        "minOverload": 0,
        "maxOverload": 18
      },
      "Forcefield Mode": {
        "minResonance": 0,
        "maxResonance": 15000,
        "minOverload": 0,
        "maxOverload": 18
      },
      "Drill Shot Mode": {
        "minResonance": 0,
        "maxResonance": 15000,
        "minOverload": 0,
        "maxOverload": 18
      },
      "Rocket Mode": {
        "minResonance": 0,
        "maxResonance": 15000,
        "minOverload": 0,
        "maxOverload": 18
      },
      "Soccer Mode": {
        "minResonance": 0,
        "maxResonance": 15000,
        "minOverload": 0,
        "maxOverload": 18
      },
      "Durian Mode": {
        "minResonance": 0,
        "maxResonance": 15000,
        "minOverload": 0,
        "maxOverload": 18
      },
      "Lightning Mode": {
        "minResonance": 0,
        "maxResonance": 15000,
        "minOverload": 0,
        "maxOverload": 18
      },
      "Boomerang Mode": {
        "minResonance": 0,
        "maxResonance": 15000,
        "minOverload": 0,
        "maxOverload": 18
      },
      "Guardian Mode": {
        "minResonance": 0,
        "maxResonance": 15000,
        "minOverload": 0,
        "maxOverload": 18
      },
      "Laser Mode": {
        "minResonance": 0,
        "maxResonance": 15000,
        "minOverload": 0,
        "maxOverload": 18
      },
      "Brick Mode": {
        "minResonance": 0,
        "maxResonance": 15000,
        "minOverload": 0,
        "maxOverload": 18
      },
      "Molotov Mode": {
        "minResonance": 0,
        "maxResonance": 15000,
        "minOverload": 0,
        "maxOverload": 18
      }
    },
    "fodder": {
      "Eternal": 0,
      "Legend4": 0,
      "Legend3": 0,
      "Legend2": 0,
      "Legend1": 0,
      "Legend": 18,
      "Epic3": 0,
      "Epic2": 0,
      "Epic1": 0,
      "Epic": 0
    },
    "chips": 38,
    "activeSkillLimit": 4,
    "speedMode": "normal",
    "fodderStrategy": "smart",
    "reservedLegends": 0,
    "skillStates": {
      "Drill Shot Mode": "enabled"
    },
    "lastResults": []
  },
  "survivors": {
    "harmonyEnabled": true,
    "harmonyLevel": 49,
    "mainId": "Venato",
    "leftSynergyId": "Metalia",
    "rightSynergyId": "Taloxa",
    "teamworkIds": [
      "Raphael",
      "Taloxa",
      "Nezha",
      "Elaine"
    ],
    "stars": {
      "Venato": 13,
      "Taloxa": 10,
      "Elaine": 1,
      "Master Yang": 1,
      "Metalia": 7,
      "Joey": 1,
      "Raphael": 12,
      "Leonardo": 6,
      "Loki": 4,
      "Nezha": 12,
      "Vulcan": 7,
      "Donatello": 12,
      "Michelangelo": 10,
      "Splinter": 6,
      "April": 6,
      "Common": 5,
      "King": 5,
      "Tsukuyomi": 5,
      "Catnips": 5,
      "Worm": 5,
      "Wesson": 5,
      "Yelena": 5,
      "Spongebob": 0,
      "Patrick": 0,
      "Sandy": 0,
      "Squidward": 0
    },
    "matrixCores": 0
  },
  "collectibles": {
    "stars": {
      "Human Genome Mapping": 8,
      "Book of Ancient Wisdom": 8,
      "Immortal Lucky Coin": 8,
      "Instellar Transition Matrix Design": 8,
      "Angelic Tear Crystal": 8,
      "Unicorn's Horn": 8,
      "Otherworld Key": 8,
      "Starcore Diamond": 8,
      "High-Lat Energy Cube": 8,
      "Void Bloom": 8,
      "Eye of True Vision": 8,
      "Life Hourglass": 8,
      "Nano-Mimetic Mask": 8,
      "Dice of Destiny": 8,
      "Dimension Foil": 8,
      "Mental Sync Helm": 8,
      "Atomic Mech": 8,
      "Time Essence Bottle": 8,
      "Dragon Tooth": 8,
      "Hyper Neuron": 8,
      "Cyber Totem": 8,
      "Clone Mirror": 8,
      "Dreamscape Puzzle": 8,
      "Gene Splicer": 8,
      "Memory Editor": 10,
      "Temporal Rewinder": 8,
      "Spatial Rewinder": 8,
      "Holodream Fluid": 10,
      "Dark Matter Construct": 8,
      "Timeline Cube": 8,
      "Omni-Symbiote": 8,
      "Prophet's Tarot": 8,
      "Aquarius Starlight": 8,
      "Pisces Starlight": 8,
      "Aries Starlight": 8,
      "Taurus Starlight": 10,
      "Gravity Singularity": 0,
      "Ultimate Infinite Source": 1,
      "Golden Cutlery": 8,
      "Old Medical Book": 8,
      "Savior's Memento": 8,
      "Safehouse Map": 8,
      "Lucky Charm": 8,
      "Scientific Luminary's Journal": 8,
      "Super Circuit Board": 8,
      "Mystical Halo": 8,
      "Tablet of Epics": 8,
      "Primordial War Drum": 8,
      "Flaming Plume": 8,
      "Astral Dewdrop": 8,
      "Nuclear Battery": 8,
      "Plasma Sword": 8,
      "Golden Horn": 8,
      "Elemental Ring": 8,
      "Anti-Gravity Device": 8,
      "Hydraulic Flipper": 8,
      "Superhuman Pill": 8,
      "Comms Conch": 8,
      "Mini Dyson Sphere": 8,
      "Micro Artificial Sun": 8,
      "Klein Bottle": 8,
      "Antiparticle Gourd": 8,
      "Wildfire Furnace": 8,
      "Infinity Score": 8,
      "Cosmic Compass": 8,
      "Wormhole Detector": 8,
      "Shuttle Capsule": 8,
      "Neurochip": 8,
      "Star-Rail Passenger Card": 8,
      "Portable Mech Case": 8,
      "Geocore Orb": 8,
      "Aquacore Orb": 8,
      "Pyrocore Orb": 8,
      "Aerocore Orb": 8,
      "Gemini Starlight": 8,
      "Cancer Starlight": 8,
      "Leo Starlight": 8,
      "Virgo Starlight": 8,
      "Mystery Star": 6,
      "Grandiose Fireworks": 6,
      "Passionate Diamond Ring": 6,
      "Dreamheart Cake": 6,
      "Limited Easter Egg": 6,
      "Vitality Seed": 6,
      "Unique Leaf": 6,
      "Bizarre Crystal": 6,
      "Aerosorb Watering Can": 6,
      "Phantasmal Lure": 6,
      "Auto Pump": 6,
      "Sports Medal": 6,
      "World Tree Leaf Sample": 6,
      "Elephant Doll": 6,
      "Birthday Crown": 6,
      "Fruit Juicer": 6,
      "Crystal Ball": 6,
      "Dice Remote": 6,
      "Collectible Card": 6,
      "Lion Dancer": 6,
      "Heart Candle": 6,
      "Rare Moon Ore": 6,
      "Lucky Knot": 6,
      "Goldleaf Donut": 6,
      "Bunny Ornament": 6,
      "Needlework Kit": 6,
      "Brand-new Compass": 6,
      "Sorting Magic Hat": 6,
      "Bionic Mechafin": 6,
      "Firefly Bottle": 6,
      "EM Cage": 6,
      "Elemental Heart": 6,
      "Lover's Lock": 6,
      "Magic Succulent": 6,
      "Yellow Duckie": 6,
      "Hair Clipper": 6,
      "Angel Fruit": 6,
      "Film Reel": 6,
      "Astronaut Helmet": 6,
      "Childhood Puzzle": 6,
      "Frozen Flame": 6,
      "Photo Album": 6,
      "Symbio-Bloom": 6,
      "Mech Drivecore": 6,
      "Solar Fruit": 6,
      "Wasteland Crown": 6,
      "Martial Arts Trophy": 6,
      "Hemocoolant": 6,
      "Compound No. 6": 6,
      "Echo Doubler": 6,
      "Shellverse": 6,
      "Illusory Eye": 6,
      "Universal Key": 6,
      "Literary Medal": 6,
      "Prehistoric Reactor": 6,
      "Quark Blade": 6,
      "Mirror Shield": 6,
      "Micro-Void Amber": 6,
      "Dominion Scepter": 6
    },
    "customSets": [
      {
        "level": 0,
        "collectibles": [
          "Memory Editor",
          "Pisces Starlight",
          "Dark Matter Construct",
          "Angelic Tear Crystal"
        ]
      },
      {
        "level": 0,
        "collectibles": [
          "Taurus Starlight",
          "Holodream Fluid",
          "Starcore Diamond",
          "Otherworld Key",
          "Unicorn's Horn",
          "Hyper Neuron",
          "Time Essence Bottle",
          "Human Genome Mapping"
        ]
      },
      {
        "level": 0,
        "collectibles": [
          "Cyber Totem",
          "Aquarius Starlight",
          "Life Hourglass",
          "Dice of Destiny",
          "Dimension Foil",
          "Mental Sync Helm",
          "Atomic Mech",
          "None"
        ]
      },
      {
        "level": 0,
        "collectibles": [
          "Spatial Rewinder",
          "Book of Ancient Wisdom",
          "Aries Starlight",
          "Immortal Lucky Coin",
          "Temporal Rewinder",
          "Timeline Cube",
          "Dragon Tooth",
          "None"
        ]
      }
    ]
  },
  "pets": {
    "active": {
      "petId": "Umbral Soul",
      "skills": [
        "chilled",
        "shieldDamage",
        "xenoResDamage",
        "atkPercent"
      ]
    },
    "assists": [
      {
        "petId": "Umbral Soul",
        "skills": [
          "poisoned",
          "xenoResDamage",
          "xenoResChance",
          "atkPercent"
        ]
      },
      {
        "petId": "Umbral Soul",
        "skills": [
          "atkPercent",
          "weakened",
          "shieldDamage",
          "xenoResDamage"
        ]
      },
      {
        "petId": "Umbral Soul",
        "skills": [
          "xenoResDamage",
          "shieldDamage",
          "chilled",
          "atkPercent"
        ]
      },
      {
        "petId": "Umbral Soul",
        "skills": [
          "xenoResDamage",
          "shieldDamage",
          "atkPercent",
          "xenoResChance"
        ]
      },
      {
        "petId": "Puffo",
        "skills": [
          "xenoResDamage",
          "shieldDamage",
          "poisoned",
          "atkPercent"
        ]
      },
      {
        "petId": "Puffo",
        "skills": [
          "xenoResDamage",
          "poisoned",
          "shieldDamage",
          "atkPercent"
        ]
      }
    ],
    "stars": {
      "Umbral Soul": 10,
      "Capy": 3,
      "Crucker": 10,
      "Puffo": 10,
      "King Blizzblast": 3,
      "Nutjob": 3,
      "Gourmeow": 3
    },
    "syncRateOverride": 240
  },
  "mounts": {
    "activeMountId": "Ruinous Warskitter",
    "mounts": {
      "Doomsteed": {
        "enabled": true,
        "stars": 2,
        "source": "board",
        "sioStats": {
          "weakened": 108,
          "chilled": 108,
          "poisoned": 81,
          "shieldDamage": 42,
          "damageBoss": 14,
          "laceration": 18,
          "skillDamage": 81
        },
        "placements": [
          {
            "id": "Doomsteed_p_0_T_gold_0_0",
            "shape": "T",
            "quality": "gold",
            "stat": null,
            "mountId": "Doomsteed",
            "row": 0,
            "col": 0,
            "rotation": 180
          },
          {
            "id": "Doomsteed_p_1_T_gold_0_2",
            "shape": "T",
            "quality": "gold",
            "stat": null,
            "mountId": "Doomsteed",
            "row": 0,
            "col": 2,
            "rotation": 270
          },
          {
            "id": "Doomsteed_p_2_J_gold_0_4",
            "shape": "J",
            "quality": "gold",
            "stat": null,
            "mountId": "Doomsteed",
            "row": 0,
            "col": 4,
            "rotation": 270
          },
          {
            "id": "Doomsteed_p_3_J_gold_0_6",
            "shape": "J",
            "quality": "gold",
            "stat": null,
            "mountId": "Doomsteed",
            "row": 0,
            "col": 6,
            "rotation": 270
          },
          {
            "id": "Doomsteed_p_4_L_gold_0_8",
            "shape": "L",
            "quality": "gold",
            "stat": null,
            "mountId": "Doomsteed",
            "row": 0,
            "col": 8,
            "rotation": 270
          },
          {
            "id": "Doomsteed_p_5_I_gold_0_10",
            "shape": "I",
            "quality": "gold",
            "stat": null,
            "mountId": "Doomsteed",
            "row": 0,
            "col": 10,
            "rotation": 90
          },
          {
            "id": "Doomsteed_p_6_I_gold_0_11",
            "shape": "I",
            "quality": "gold",
            "stat": null,
            "mountId": "Doomsteed",
            "row": 0,
            "col": 11,
            "rotation": 90
          },
          {
            "id": "Doomsteed_p_7_T_gold_1_0",
            "shape": "T",
            "quality": "gold",
            "stat": null,
            "mountId": "Doomsteed",
            "row": 1,
            "col": 0,
            "rotation": 90
          },
          {
            "id": "Doomsteed_p_8_J_gold_1_4",
            "shape": "J",
            "quality": "gold",
            "stat": null,
            "mountId": "Doomsteed",
            "row": 1,
            "col": 4,
            "rotation": 90
          },
          {
            "id": "Doomsteed_p_9_J_gold_1_6",
            "shape": "J",
            "quality": "gold",
            "stat": null,
            "mountId": "Doomsteed",
            "row": 1,
            "col": 6,
            "rotation": 90
          },
          {
            "id": "Doomsteed_p_10_L_gold_1_8",
            "shape": "L",
            "quality": "gold",
            "stat": null,
            "mountId": "Doomsteed",
            "row": 1,
            "col": 8,
            "rotation": 90
          },
          {
            "id": "Doomsteed_p_11_T_gold_2_1",
            "shape": "T",
            "quality": "gold",
            "stat": null,
            "mountId": "Doomsteed",
            "row": 2,
            "col": 1,
            "rotation": 0
          },
          {
            "id": "Doomsteed_p_12_O_gold_4_0",
            "shape": "O",
            "quality": "gold",
            "stat": null,
            "mountId": "Doomsteed",
            "row": 4,
            "col": 0,
            "rotation": 0
          },
          {
            "id": "Doomsteed_p_13_O_gold_4_2",
            "shape": "O",
            "quality": "gold",
            "stat": null,
            "mountId": "Doomsteed",
            "row": 4,
            "col": 2,
            "rotation": 0
          },
          {
            "id": "Doomsteed_p_14_I_gold_4_4",
            "shape": "I",
            "quality": "gold",
            "stat": null,
            "mountId": "Doomsteed",
            "row": 4,
            "col": 4,
            "rotation": 90
          },
          {
            "id": "Doomsteed_p_15_I_gold_4_5",
            "shape": "I",
            "quality": "gold",
            "stat": null,
            "mountId": "Doomsteed",
            "row": 4,
            "col": 5,
            "rotation": 90
          },
          {
            "id": "Doomsteed_p_16_J_gold_4_6",
            "shape": "J",
            "quality": "gold",
            "stat": null,
            "mountId": "Doomsteed",
            "row": 4,
            "col": 6,
            "rotation": 270
          },
          {
            "id": "Doomsteed_p_17_L_gold_4_8",
            "shape": "L",
            "quality": "gold",
            "stat": null,
            "mountId": "Doomsteed",
            "row": 4,
            "col": 8,
            "rotation": 270
          },
          {
            "id": "Doomsteed_p_18_I_gold_4_10",
            "shape": "I",
            "quality": "gold",
            "stat": null,
            "mountId": "Doomsteed",
            "row": 4,
            "col": 10,
            "rotation": 90
          },
          {
            "id": "Doomsteed_p_19_I_gold_4_11",
            "shape": "I",
            "quality": "gold",
            "stat": null,
            "mountId": "Doomsteed",
            "row": 4,
            "col": 11,
            "rotation": 90
          },
          {
            "id": "Doomsteed_p_20_J_gold_5_6",
            "shape": "J",
            "quality": "gold",
            "stat": null,
            "mountId": "Doomsteed",
            "row": 5,
            "col": 6,
            "rotation": 90
          },
          {
            "id": "Doomsteed_p_21_L_gold_5_8",
            "shape": "L",
            "quality": "gold",
            "stat": null,
            "mountId": "Doomsteed",
            "row": 5,
            "col": 8,
            "rotation": 90
          },
          {
            "id": "Doomsteed_p_22_O_gold_6_0",
            "shape": "O",
            "quality": "gold",
            "stat": null,
            "mountId": "Doomsteed",
            "row": 6,
            "col": 0,
            "rotation": 0
          },
          {
            "id": "Doomsteed_p_23_O_gold_6_2",
            "shape": "O",
            "quality": "gold",
            "stat": null,
            "mountId": "Doomsteed",
            "row": 6,
            "col": 2,
            "rotation": 0
          }
        ]
      },
      "Tech Hoverboard": {
        "enabled": true,
        "stars": 7,
        "source": "board",
        "sioStats": {
          "critDamage": 22,
          "weakened": 54,
          "chilled": 54,
          "poisoned": 27,
          "shieldDamage": 56,
          "damageBoss": 3.5,
          "laceration": 18,
          "skillDamage": 108
        },
        "placements": [
          {
            "id": "Tech Hoverboard_p_0_I_gold_0_0",
            "shape": "I",
            "quality": "gold",
            "stat": null,
            "mountId": "Tech Hoverboard",
            "row": 0,
            "col": 0,
            "rotation": 90
          },
          {
            "id": "Tech Hoverboard_p_1_I_gold_0_1",
            "shape": "I",
            "quality": "gold",
            "stat": null,
            "mountId": "Tech Hoverboard",
            "row": 0,
            "col": 1,
            "rotation": 90
          },
          {
            "id": "Tech Hoverboard_p_2_I_gold_0_2",
            "shape": "I",
            "quality": "gold",
            "stat": null,
            "mountId": "Tech Hoverboard",
            "row": 0,
            "col": 2,
            "rotation": 90
          },
          {
            "id": "Tech Hoverboard_p_3_I_gold_0_3",
            "shape": "I",
            "quality": "gold",
            "stat": null,
            "mountId": "Tech Hoverboard",
            "row": 0,
            "col": 3,
            "rotation": 90
          },
          {
            "id": "Tech Hoverboard_p_4_I_gold_0_4",
            "shape": "I",
            "quality": "gold",
            "stat": null,
            "mountId": "Tech Hoverboard",
            "row": 0,
            "col": 4,
            "rotation": 90
          },
          {
            "id": "Tech Hoverboard_p_5_T_gold_0_5",
            "shape": "T",
            "quality": "gold",
            "stat": null,
            "mountId": "Tech Hoverboard",
            "row": 0,
            "col": 5,
            "rotation": 180
          },
          {
            "id": "Tech Hoverboard_p_6_T_gold_0_7",
            "shape": "T",
            "quality": "gold",
            "stat": null,
            "mountId": "Tech Hoverboard",
            "row": 0,
            "col": 7,
            "rotation": 270
          },
          {
            "id": "Tech Hoverboard_p_7_T_gold_1_5",
            "shape": "T",
            "quality": "gold",
            "stat": null,
            "mountId": "Tech Hoverboard",
            "row": 1,
            "col": 5,
            "rotation": 90
          },
          {
            "id": "Tech Hoverboard_p_8_T_gold_2_6",
            "shape": "T",
            "quality": "gold",
            "stat": null,
            "mountId": "Tech Hoverboard",
            "row": 2,
            "col": 6,
            "rotation": 0
          },
          {
            "id": "Tech Hoverboard_p_9_O_gold_4_0",
            "shape": "O",
            "quality": "gold",
            "stat": null,
            "mountId": "Tech Hoverboard",
            "row": 4,
            "col": 0,
            "rotation": 0
          },
          {
            "id": "Tech Hoverboard_p_10_I_gold_4_2",
            "shape": "I",
            "quality": "gold",
            "stat": null,
            "mountId": "Tech Hoverboard",
            "row": 4,
            "col": 2,
            "rotation": 90
          },
          {
            "id": "Tech Hoverboard_p_11_I_gold_4_3",
            "shape": "I",
            "quality": "gold",
            "stat": null,
            "mountId": "Tech Hoverboard",
            "row": 4,
            "col": 3,
            "rotation": 90
          },
          {
            "id": "Tech Hoverboard_p_12_L_gold_4_4",
            "shape": "L",
            "quality": "gold",
            "stat": null,
            "mountId": "Tech Hoverboard",
            "row": 4,
            "col": 4,
            "rotation": 270
          },
          {
            "id": "Tech Hoverboard_p_13_T_gold_4_6",
            "shape": "T",
            "quality": "gold",
            "stat": null,
            "mountId": "Tech Hoverboard",
            "row": 4,
            "col": 6,
            "rotation": 180
          },
          {
            "id": "Tech Hoverboard_p_14_L_gold_5_4",
            "shape": "L",
            "quality": "gold",
            "stat": null,
            "mountId": "Tech Hoverboard",
            "row": 5,
            "col": 4,
            "rotation": 90
          },
          {
            "id": "Tech Hoverboard_p_15_L_gold_5_6",
            "shape": "L",
            "quality": "gold",
            "stat": null,
            "mountId": "Tech Hoverboard",
            "row": 5,
            "col": 6,
            "rotation": 90
          },
          {
            "id": "Tech Hoverboard_p_16_T_gold_5_7",
            "shape": "T",
            "quality": "gold",
            "stat": null,
            "mountId": "Tech Hoverboard",
            "row": 5,
            "col": 7,
            "rotation": 270
          },
          {
            "id": "Tech Hoverboard_p_17_O_gold_6_0",
            "shape": "O",
            "quality": "gold",
            "stat": null,
            "mountId": "Tech Hoverboard",
            "row": 6,
            "col": 0,
            "rotation": 0
          }
        ]
      },
      "Electric Scooter": {
        "enabled": true,
        "stars": 7,
        "source": "sio-summary",
        "sioStats": {
          "critDamage": 22,
          "weakened": 27,
          "chilled": 27,
          "shieldDamage": 56,
          "damageBoss": 10.5,
          "laceration": 6,
          "skillDamage": 81
        },
        "placements": []
      },
      "Netherflame Stalker": {
        "enabled": true,
        "stars": 1,
        "source": "board",
        "sioStats": {
          "weakened": 81,
          "chilled": 73,
          "poisoned": 54,
          "shieldDamage": 42,
          "damageBoss": 12.5,
          "laceration": 29,
          "skillDamage": 104
        },
        "placements": [
          {
            "id": "Netherflame Stalker_p_0_T_gold_0_0",
            "shape": "T",
            "quality": "gold",
            "stat": null,
            "mountId": "Netherflame Stalker",
            "row": 0,
            "col": 0,
            "rotation": 90
          },
          {
            "id": "Netherflame Stalker_p_1_T_gold_0_1",
            "shape": "T",
            "quality": "gold",
            "stat": null,
            "mountId": "Netherflame Stalker",
            "row": 0,
            "col": 1,
            "rotation": 180
          },
          {
            "id": "Netherflame Stalker_p_2_I_gold_0_4",
            "shape": "I",
            "quality": "gold",
            "stat": null,
            "mountId": "Netherflame Stalker",
            "row": 0,
            "col": 4,
            "rotation": 90
          },
          {
            "id": "Netherflame Stalker_p_3_J_gold_0_5",
            "shape": "J",
            "quality": "gold",
            "stat": null,
            "mountId": "Netherflame Stalker",
            "row": 0,
            "col": 5,
            "rotation": 270
          },
          {
            "id": "Netherflame Stalker_p_4_T_gold_0_7",
            "shape": "T",
            "quality": "gold",
            "stat": null,
            "mountId": "Netherflame Stalker",
            "row": 0,
            "col": 7,
            "rotation": 180
          },
          {
            "id": "Netherflame Stalker_p_5_O_purple1_0_10",
            "shape": "O",
            "quality": "purple1",
            "stat": null,
            "mountId": "Netherflame Stalker",
            "row": 0,
            "col": 10,
            "rotation": 0
          },
          {
            "id": "Netherflame Stalker_p_6_T_purple1_1_2",
            "shape": "T",
            "quality": "purple1",
            "stat": null,
            "mountId": "Netherflame Stalker",
            "row": 1,
            "col": 2,
            "rotation": 270
          },
          {
            "id": "Netherflame Stalker_p_7_J_gold_1_5",
            "shape": "J",
            "quality": "gold",
            "stat": null,
            "mountId": "Netherflame Stalker",
            "row": 1,
            "col": 5,
            "rotation": 90
          },
          {
            "id": "Netherflame Stalker_p_8_L_gold_1_7",
            "shape": "L",
            "quality": "gold",
            "stat": null,
            "mountId": "Netherflame Stalker",
            "row": 1,
            "col": 7,
            "rotation": 90
          },
          {
            "id": "Netherflame Stalker_p_9_T_gold_1_8",
            "shape": "T",
            "quality": "gold",
            "stat": null,
            "mountId": "Netherflame Stalker",
            "row": 1,
            "col": 8,
            "rotation": 270
          },
          {
            "id": "Netherflame Stalker_p_10_T_purple_2_0",
            "shape": "T",
            "quality": "purple",
            "stat": null,
            "mountId": "Netherflame Stalker",
            "row": 2,
            "col": 0,
            "rotation": 0
          },
          {
            "id": "Netherflame Stalker_p_11_O_gold_2_10",
            "shape": "O",
            "quality": "gold",
            "stat": null,
            "mountId": "Netherflame Stalker",
            "row": 2,
            "col": 10,
            "rotation": 0
          },
          {
            "id": "Netherflame Stalker_p_12_L_gold_4_0",
            "shape": "L",
            "quality": "gold",
            "stat": null,
            "mountId": "Netherflame Stalker",
            "row": 4,
            "col": 0,
            "rotation": 180
          },
          {
            "id": "Netherflame Stalker_p_13_L_purple1_4_1",
            "shape": "L",
            "quality": "purple1",
            "stat": null,
            "mountId": "Netherflame Stalker",
            "row": 4,
            "col": 1,
            "rotation": 0
          },
          {
            "id": "Netherflame Stalker_p_14_O_gold_4_4",
            "shape": "O",
            "quality": "gold",
            "stat": null,
            "mountId": "Netherflame Stalker",
            "row": 4,
            "col": 4,
            "rotation": 0
          },
          {
            "id": "Netherflame Stalker_p_15_L_gold_4_6",
            "shape": "L",
            "quality": "gold",
            "stat": null,
            "mountId": "Netherflame Stalker",
            "row": 4,
            "col": 6,
            "rotation": 180
          },
          {
            "id": "Netherflame Stalker_p_16_L_gold_4_7",
            "shape": "L",
            "quality": "gold",
            "stat": null,
            "mountId": "Netherflame Stalker",
            "row": 4,
            "col": 7,
            "rotation": 0
          },
          {
            "id": "Netherflame Stalker_p_17_O_gold_4_10",
            "shape": "O",
            "quality": "gold",
            "stat": null,
            "mountId": "Netherflame Stalker",
            "row": 4,
            "col": 10,
            "rotation": 0
          },
          {
            "id": "Netherflame Stalker_p_18_O_gold_6_0",
            "shape": "O",
            "quality": "gold",
            "stat": null,
            "mountId": "Netherflame Stalker",
            "row": 6,
            "col": 0,
            "rotation": 0
          },
          {
            "id": "Netherflame Stalker_p_19_O_gold_6_2",
            "shape": "O",
            "quality": "gold",
            "stat": null,
            "mountId": "Netherflame Stalker",
            "row": 6,
            "col": 2,
            "rotation": 0
          },
          {
            "id": "Netherflame Stalker_p_20_I_gold_6_4",
            "shape": "I",
            "quality": "gold",
            "stat": null,
            "mountId": "Netherflame Stalker",
            "row": 6,
            "col": 4,
            "rotation": 0
          },
          {
            "id": "Netherflame Stalker_p_21_J_gold_6_8",
            "shape": "J",
            "quality": "gold",
            "stat": null,
            "mountId": "Netherflame Stalker",
            "row": 6,
            "col": 8,
            "rotation": 180
          },
          {
            "id": "Netherflame Stalker_p_22_J_purple_6_9",
            "shape": "J",
            "quality": "purple",
            "stat": null,
            "mountId": "Netherflame Stalker",
            "row": 6,
            "col": 9,
            "rotation": 0
          },
          {
            "id": "Netherflame Stalker_p_23_I_gold_7_4",
            "shape": "I",
            "quality": "gold",
            "stat": null,
            "mountId": "Netherflame Stalker",
            "row": 7,
            "col": 4,
            "rotation": 0
          }
        ]
      },
      "Ruinous Warskitter": {
        "enabled": true,
        "stars": 0,
        "source": "board",
        "sioStats": {
          "weakened": 97,
          "chilled": 35,
          "poisoned": 167,
          "shieldDamage": 72,
          "damageBoss": 7.5,
          "laceration": 27,
          "skillDamage": 181
        },
        "placements": [
          {
            "id": "Ruinous Warskitter_p_0_I_gold1_0_0",
            "shape": "I",
            "quality": "gold1",
            "stat": null,
            "mountId": "Ruinous Warskitter",
            "row": 0,
            "col": 0,
            "rotation": 90
          },
          {
            "id": "Ruinous Warskitter_p_1_I_gold1_0_1",
            "shape": "I",
            "quality": "gold1",
            "stat": null,
            "mountId": "Ruinous Warskitter",
            "row": 0,
            "col": 1,
            "rotation": 90
          },
          {
            "id": "Ruinous Warskitter_p_2_O_gold1_0_2",
            "shape": "O",
            "quality": "gold1",
            "stat": null,
            "mountId": "Ruinous Warskitter",
            "row": 0,
            "col": 2,
            "rotation": 0
          },
          {
            "id": "Ruinous Warskitter_p_3_O_gold_0_4",
            "shape": "O",
            "quality": "gold",
            "stat": null,
            "mountId": "Ruinous Warskitter",
            "row": 0,
            "col": 4,
            "rotation": 0
          },
          {
            "id": "Ruinous Warskitter_p_4_I_gold1_0_6",
            "shape": "I",
            "quality": "gold1",
            "stat": null,
            "mountId": "Ruinous Warskitter",
            "row": 0,
            "col": 6,
            "rotation": 90
          },
          {
            "id": "Ruinous Warskitter_p_5_I_gold_0_7",
            "shape": "I",
            "quality": "gold",
            "stat": null,
            "mountId": "Ruinous Warskitter",
            "row": 0,
            "col": 7,
            "rotation": 90
          },
          {
            "id": "Ruinous Warskitter_p_6_T_gold1_0_8",
            "shape": "T",
            "quality": "gold1",
            "stat": null,
            "mountId": "Ruinous Warskitter",
            "row": 0,
            "col": 8,
            "rotation": 180
          },
          {
            "id": "Ruinous Warskitter_p_7_T_gold1_0_10",
            "shape": "T",
            "quality": "gold1",
            "stat": null,
            "mountId": "Ruinous Warskitter",
            "row": 0,
            "col": 10,
            "rotation": 270
          },
          {
            "id": "Ruinous Warskitter_p_8_T_gold1_1_8",
            "shape": "T",
            "quality": "gold1",
            "stat": null,
            "mountId": "Ruinous Warskitter",
            "row": 1,
            "col": 8,
            "rotation": 90
          },
          {
            "id": "Ruinous Warskitter_p_9_O_gold1_2_2",
            "shape": "O",
            "quality": "gold1",
            "stat": null,
            "mountId": "Ruinous Warskitter",
            "row": 2,
            "col": 2,
            "rotation": 0
          },
          {
            "id": "Ruinous Warskitter_p_10_O_gold_2_4",
            "shape": "O",
            "quality": "gold",
            "stat": null,
            "mountId": "Ruinous Warskitter",
            "row": 2,
            "col": 4,
            "rotation": 0
          },
          {
            "id": "Ruinous Warskitter_p_11_T_gold1_2_9",
            "shape": "T",
            "quality": "gold1",
            "stat": null,
            "mountId": "Ruinous Warskitter",
            "row": 2,
            "col": 9,
            "rotation": 0
          },
          {
            "id": "Ruinous Warskitter_p_12_I_red_4_0",
            "shape": "I",
            "quality": "red",
            "stat": null,
            "mountId": "Ruinous Warskitter",
            "row": 4,
            "col": 0,
            "rotation": 90
          },
          {
            "id": "Ruinous Warskitter_p_13_I_gold1_4_1",
            "shape": "I",
            "quality": "gold1",
            "stat": null,
            "mountId": "Ruinous Warskitter",
            "row": 4,
            "col": 1,
            "rotation": 90
          },
          {
            "id": "Ruinous Warskitter_p_14_O_gold1_4_2",
            "shape": "O",
            "quality": "gold1",
            "stat": null,
            "mountId": "Ruinous Warskitter",
            "row": 4,
            "col": 2,
            "rotation": 0
          },
          {
            "id": "Ruinous Warskitter_p_15_O_gold_4_4",
            "shape": "O",
            "quality": "gold",
            "stat": null,
            "mountId": "Ruinous Warskitter",
            "row": 4,
            "col": 4,
            "rotation": 0
          },
          {
            "id": "Ruinous Warskitter_p_16_L_red_4_6",
            "shape": "L",
            "quality": "red",
            "stat": null,
            "mountId": "Ruinous Warskitter",
            "row": 4,
            "col": 6,
            "rotation": 270
          },
          {
            "id": "Ruinous Warskitter_p_17_J_gold1_4_8",
            "shape": "J",
            "quality": "gold1",
            "stat": null,
            "mountId": "Ruinous Warskitter",
            "row": 4,
            "col": 8,
            "rotation": 270
          },
          {
            "id": "Ruinous Warskitter_p_18_J_gold1_4_10",
            "shape": "J",
            "quality": "gold1",
            "stat": null,
            "mountId": "Ruinous Warskitter",
            "row": 4,
            "col": 10,
            "rotation": 270
          },
          {
            "id": "Ruinous Warskitter_p_19_L_gold1_5_6",
            "shape": "L",
            "quality": "gold1",
            "stat": null,
            "mountId": "Ruinous Warskitter",
            "row": 5,
            "col": 6,
            "rotation": 90
          },
          {
            "id": "Ruinous Warskitter_p_20_J_gold1_5_8",
            "shape": "J",
            "quality": "gold1",
            "stat": null,
            "mountId": "Ruinous Warskitter",
            "row": 5,
            "col": 8,
            "rotation": 90
          },
          {
            "id": "Ruinous Warskitter_p_21_J_gold1_5_10",
            "shape": "J",
            "quality": "gold1",
            "stat": null,
            "mountId": "Ruinous Warskitter",
            "row": 5,
            "col": 10,
            "rotation": 90
          },
          {
            "id": "Ruinous Warskitter_p_22_O_gold1_6_2",
            "shape": "O",
            "quality": "gold1",
            "stat": null,
            "mountId": "Ruinous Warskitter",
            "row": 6,
            "col": 2,
            "rotation": 0
          },
          {
            "id": "Ruinous Warskitter_p_23_O_gold_6_4",
            "shape": "O",
            "quality": "gold",
            "stat": null,
            "mountId": "Ruinous Warskitter",
            "row": 6,
            "col": 4,
            "rotation": 0
          }
        ]
      }
    },
    "bag": [],
    "referenceFixedAtk": 0,
    "sioSnapshot": {
      "modelVersion": "sio-mounts-v5-2026-04",
      "activeMountId": "Ruinous Warskitter",
      "mounts": {
        "Doomsteed": {
          "enabled": true,
          "stars": 1,
          "stats": {
            "weakened": 108,
            "chilled": 108,
            "shieldDamage": 42,
            "damageBoss": 14,
            "laceration": 18,
            "skillDamage": 81
          }
        },
        "Tech Hoverboard": {
          "enabled": true,
          "stars": 7,
          "stats": {
            "critDamage": 22,
            "weakened": 54,
            "chilled": 54,
            "poisoned": 27,
            "shieldDamage": 56,
            "damageBoss": 3.5,
            "laceration": 18,
            "skillDamage": 108
          }
        },
        "Electric Scooter": {
          "enabled": true,
          "stars": 7,
          "stats": {
            "critDamage": 22,
            "weakened": 27,
            "chilled": 27,
            "shieldDamage": 56,
            "damageBoss": 10.5,
            "laceration": 6,
            "skillDamage": 81
          }
        },
        "Netherflame Stalker": {
          "enabled": true,
          "stars": 0,
          "stats": {
            "weakened": 81,
            "chilled": 73,
            "poisoned": 54,
            "shieldDamage": 42,
            "damageBoss": 12.5,
            "laceration": 29,
            "skillDamage": 104
          }
        },
        "Ruinous Warskitter": {
          "enabled": true,
          "stars": 0,
          "stats": {
            "weakened": 97,
            "chilled": 35,
            "poisoned": 167,
            "shieldDamage": 72,
            "damageBoss": 7.5,
            "laceration": 27,
            "skillDamage": 181
          }
        }
      }
    }
  },
  "guild": {
    "clanLevel": 18,
    "turf": {
      "atkEquipPercent": [
        15,
        24
      ],
      "atkHeroPercent": [
        8,
        24
      ],
      "lme1Damage": [
        20,
        50,
        90,
        90
      ],
      "lme2Damage": [
        20,
        50,
        90,
        90
      ]
    }
  }
} as const;
