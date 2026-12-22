/**
 * 「详细属性 → 特工属性」左侧中文标签 48x12 灰度模板（4-bit hex，由高清游戏截图自动提取）
 */
export const DETAILED_STATS_LABEL_W = 48;
export const DETAILED_STATS_LABEL_H = 12;

export type DetailedStatsStatField =
  | 'baseAtk'
  | 'baseHp'
  | 'atkPercent'
  | 'hpPercent'
  | 'finalAtk'
  | 'finalHp'
  | 'critRate'
  | 'critDamage'
  | 'skillDamage'
  | 'shieldDamage'
  | 'poisoned'
  | 'weakened'
  | 'chilled'
  | 'laceration'
  | 'divineFire'
  | 'moveSpeed'
  | 'moveSpeedCap'
  | 'petAtk'
  | 'xenoSyncRate';

export interface DetailedStatsLabelTemplate {
  key: string;
  field: DetailedStatsStatField | null;
  labelZh: string;
  expectPercent: boolean;
  aspect: number;
  hex: string;
}

export const DETAILED_STATS_LABEL_TEMPLATES: readonly DetailedStatsLabelTemplate[] = [
  {
    key: 'baseAtk',
    field: 'baseAtk',
    labelZh: '基础攻击',
    expectPercent: false,
    aspect: 4.318,
    hex: '03f40009c0000000000600000000005600000000006300007fffffffff004fff440f04400ffff0ff444100444bf8444006f91116f0000ffb2f0f0ff00effe1fffff400fffffffff000fffffff0000fc00f0f0ff000ff0df31ff400111af7111000fdbbbdf0003feb2fbfbff000ffaff00e60000007f6000004fb6669f0004fff1ffffff000ff6ff20f300dffffffffffffffffffffb0ff0f001f800000ff00e8df2009999dfb999907fd004ff0004f0f2f0f01f000ff40affc00004100f602401ff97f16fb100f0f2f0f01f001fff01ff30000f500f608f0ff7fffff6fb00f0f2f0f01f00ffff2fffe3000f509f608f040006f0001000fff2ffffff00f44aff64ff300ffbefdbff00ffffffffa000f5016666ff00000ef1005f1006666666ff0',
  },
  {
    key: 'baseHp',
    field: 'baseHp',
    labelZh: '基础生命',
    expectPercent: false,
    aspect: 4.13,
    hex: '037000027000000000070000000000710000000007f700007fffffffff004fff660f0650005f00f200000000cfffa00005f9000ff0003feb2f0f0ff000ef4ef64440003ffb06ff4000fecccff0000fc00f0f0ff000fffffffff00cfff73affff00f9222ff0000ffd2f2feff00ff10cf200000949ddddd67607f9000ff0004fef2fffffe0001001f20000001110011110efffeeeffea0ff0f011fe10000feeffeee3000ffff0ffff722f9222fb2105f0f2f0f01f000ffffffff3000f2af0f22f76df9df8ffc000f0f2f0f01f0000003f2000000f0af0f00f7fa4fffff4fb00fbf2f0fabf0000009f2000000fcdf0fbbf70999cf9997000fff2ffffff00ffffffffff40066660f2fa00777777775000700077777f00777777777720000000f0000',
  },
  {
    key: 'atkPercent',
    field: 'atkPercent',
    labelZh: '攻击加成',
    expectPercent: true,
    aspect: 4.13,
    hex: '00000670000000000f6000000071000000000000000c3b30ffff0ff6664006667fe6660000f6000ffff40042646faff3bffb6fffffb00fffffffff000fffff0fbbf400ffffffffff07a0ff80df0000002fd000000cfccf0f30f400fd007fd00007f6ff10fa0022224fd2222000f10f0f30f400f6221e61f00790efa0fa00fffffffffff000f10f0f30f400ffff6979f0079006fff00011113fd1111000f10f0f30f400f51f69ff7007e006ffb0000db00fd00d0000f10f0f30f400f50f69ff106fff00ffa0000fc00fd01f000cf0bf0f30f400f50f09f80cffffbcfff7000fc02fd01f000ff0ef0ffff408fcdfbff76f6606ff42ffb00fffffffff000f6eff0f7df40bf696f9bffa0003c0000700077777777f000706f7071072052000400bf3',
  },
  {
    key: 'hpPercent',
    field: 'hpPercent',
    labelZh: '生命加成',
    expectPercent: true,
    aspect: 4.273,
    hex: '03005d0000000000df90000000f0000000000000000f2c300f905f000000003dfbff100002f2003fffe00000003f8ff21ffffffffd001eff30aff7107ffffb3feef000ffffffffff7ffffffffd00ffffeeefffe01ffffb3f02f000ff11bff111fa007f000000f43fffff149007f05b3f02f000fc000f50b0a400bf00000000000000000007f05b3f02f000ffff4c59f07ffffffff6000ffff0ffff7007f05b3f02f000fa9f4aff705bbbffbbba000f1df0f40f7007f05b3f02f000f20f3aff0000005f0000000f0df0f00f7007f05b3f02f000f21f0af60100005f0000000feff0f4ef700f90eb3feef00dfeffeff60fffffffffff000fff60f4ff007f2bfb3ffff00efdffffbfd9666666666600000000f000003b0ff53f02e0067000620cf3',
  },
  {
    key: 'finalAtk',
    field: 'finalAtk',
    labelZh: '最终攻击',
    expectPercent: false,
    aspect: 4.13,
    hex: '077777777500027001f000000000006700000000007300000ff9999bfa0003e002fffff00ffff0ff100000000af900000ffdbbcffa001f941febbff00fffb4fffff400fffffffff00ffffffffa004f5fffe34f0000ff0efccef300000afd00002222222222104ffb20fff00000ff2ff00f3001222af72221ffffffffffa004f01ffeff1000ff0ef21f300fffffffffff8f01f10100000fc0ff102ff000ff00fecf0001111af611110ffff0ffff004ffc02fdd02000ffc0dff40000d400f607d00fccf0fa5f001330003ffe000cfff10ff30000f500f608f00f44f72ff3000bb92bb000000fff5bffffb000f507f608f0cfffffbffd708ffc17ffff000600ef715df400fffffffff07773f47527502500000177000000670000700077777777f0',
  },
  {
    key: 'finalHp',
    field: 'finalHp',
    labelZh: '最终生命',
    expectPercent: false,
    aspect: 4.318,
    hex: '0afffffff40001f001f60000000000f1000000000cfa00000ff44448fa0006c005fffff000ef00f200000003ffbff2000ffeeeeefa000f0d1ffeefd000effffffff001bff500ff810ffeeeeefa004feffff0ee0000fffffffff00ffffeeefffe0244444440004ff344fff0000ff003f200000343fffff242ffffffffffb008d09afff990061008f200000069930999904f63f56666001fd0af8019f000ffffffff3000ffff0ffff70fbbf0feff004ffc02ff440000bbbffcbb2000f4af0f50f70f97f0ea6f000b0000eefe00000000f2000000f0af0f00f70f17f85ff10000eb2e001100000000f2000000feff0f6ef7dfbdfebffe804ffc2ffffb000ffffffffff400fff80f4ff06666f6c429b0160000066f000666666666610000000f0000',
  },
  {
    key: 'critRate',
    field: 'critRate',
    labelZh: '暴击率',
    expectPercent: true,
    aspect: 3.043,
    hex: '0577777777777000000000057200000000000001bf4000000aff9999999ff0000066669ff966660005ffffffffffffff0affbbbbbbbff00000ffffffffffff00009ebbdffbdbbbfc0afffffffffff0000000005ff500000000cf63bf83fc1df3022aff222ff222000222226ff6222221000ee2efff705f903eefffeeeffeec008ffffffffffffff80015f1aff0f26fb03eefffeeeffeee500111115ff511111005fffffffeffffff22fff82f3fff521000dd000cf500dd000021002fff221020ccfffdcfcffffc4000ff000cf500ff0004ccccccffcccccc445bf7ff2fb14d2000ff003ef500ff0005ffffffffffffff0af96cff26dff00000ffffffffffff0000000002ff00000000000bf7100000000037777777777f0000000001b7000000',
  },
  {
    key: 'critDamage',
    field: 'critDamage',
    labelZh: '暴击伤害',
    expectPercent: true,
    aspect: 4.087,
    hex: '0777777776000000057000000007527000000000007900000ff99999fd0000000df00000002f68f6666600ffffffffff0ffffffffd000effffffff70009f1fffffff00fb00ec00bf0ff33333fd000bcccffccc5001fa5e130000000ffffffff0007fa0ff200000000cf0000008fa0a3f0000000bddffdd607efffefffe00fffffffffff70ffa5ffffff0000ffffffff0006fa0ff10001ffffffffff00ffa5ffffff0000111ff11008fffffffffe00cd00cf0086002fa003d02f000ffffffffff6dff4fdffc000ef00cf00f7000fa00fc02f0000cccffccc09a6f5f1d4fe00ef00ef00f7000fa0cf402f0000ff4444bf00fffbf1ff8000effffffff7000fabfc29ff0000fa9999df00405fd007600067777777f7000fa2700fe60000f87777cf0',
  },
  {
    key: 'skillDamage',
    field: 'skillDamage',
    labelZh: '技能伤害',
    expectPercent: true,
    aspect: 4.273,
    hex: '06400016000000e800060430000642f00000000005ff20002fb044ff444004f2d10fffd0006f07fd444400fffffffffffffaffffffe00ff1ffbfe510007f0ffffeed00e20016008e8ff111ff11100fffffff00f700faef111000000eeeffeee00f904bffbb000400033fdbf207fa133f0000000444ff44400fd6ffffff000fffff0666600ffa5ffffff0000ffffffff0fffabf00af000f70cf0600300ffa39ff99f0006666ff6666ffe04f31fd000fffff0fffd000fa006c02f000bbbbffbbbb0f9004fff0000f31cf0fe51000fa00fc02f0000111ff11100f9004ffd0000fffff0f00f700fa04f102f0000ffffffff0bf94cfffffb00f20cf0f47f700fa4fc0bcf0000fc0004ef0ff45f6006f600f25f80ffff000fa9d01ffe0000ffffffff0',
  },
  {
    key: 'shieldDamage',
    field: 'shieldDamage',
    labelZh: '护盾增伤',
    expectPercent: true,
    aspect: 4.318,
    hex: '0630005f000000016666676000700e205f00000c20f600000fa044ffb4300ffffffffbb000f0fffffff1003f5aff4444fff9ffffffb00ff000fe00000ff0feefeff400af1ffeeeee8ff9fa111fb00ffeeeffeee00ffefe2f3ff400ffaf1000000f80f9000fb00fd444fe44400ff5f2cfcbf408f5017f00000ff9ff99bfb00fcaffffff8006f0fffffff10df56ffffff7bff9ffffff600fcff0001ff000f0066666100df509df9cf7df80f90000000fcffffffff000f0effffff000a5009f00f70f80f90000000fcff1112ff001f1ef111cf000a500a600f70f80f90000003f1ffffffff00ff1effffff000a509f600f7bf86f00000004f0ffbbbcff00f40efbbbef000ac7f80bdf2ff6a900000001c0ff6667ff00000ef766ff000a94900ffa0',
  },
  {
    key: 'poisoned',
    field: 'poisoned',
    labelZh: '中毒目标伤害增加',
    expectPercent: true,
    aspect: 8.636,
    hex: '00c00066e6600666600266600f2a00068e6007085004000000f000bbfbb00ffff005eff00f8ffb3fffff0fffff0a00fffffff0ffffe00100f0ff00000ffeea30010d0ffe3f0ff6effffff011f1100100f0ff000009f0000eefe00ff23f0ff67fa0f0f0fffff00ffff085fff7782f00045e400ffbcf0a067f80f0f02999800000f0bb6c63f8fff60ffff00fffff0a067fb3f0f039f9e00766f0ff4960c89fb6168e660f66660a067ffffff0f4f4e00ffff0f5f9d0080e003bcfbb0fdbbf0b067f06f000fefef00100f045f981080a500ffff00fd11f0f067f00f000f0f1e00100f005f9070851500ffff00fd11f0f06ff00f000444fe00ffff005ff0208f0c00fbbf004dbbf0fe6ff00f000001f000666f0050f0008c0f00f66f000d66f02f036',
  },
  {
    key: 'weakened',
    field: 'weakened',
    labelZh: '衰弱目标伤害增加',
    expectPercent: true,
    aspect: 8.682,
    hex: '00f000660660066660066660060700005f00090940040000fffff0bd0bf00ffff00efff00f4f440fffff0fffff0900ff0111100601500b00f0ff00000feeee02040e0ffeef0ff7ef7fff90ef0ff00b00f0ff00000ff0000eefe00ff45f0ff77f7d06d0f40c400ffff00effff0f4f00044f400ffbdf09077ffffff0ff6ff00600f02e6766fffff90dfff00fffff09077f7b6690b9adb00666f0ff01609f9f99066f660f466209077f0ffb90d48f700ffff0fef1b00f0f020bbfbb0facbf0a077f1fe1e0ff1ff00b00f0cef1010f0f02011f100fa11f0f078fff0f10f61ff00b00f00ef10f0f02020ffff00fa61f0f07ff9fd9f00b00c00ffff00eff040ff0b20fbbe004abbf0fd7ff0f60600f05f00666f00e0f000ff0f10f66d000a66f03f07b',
  },
  {
    key: 'chilled',
    field: 'chilled',
    labelZh: '冰缓目标伤害增加',
    expectPercent: true,
    aspect: 8.304,
    hex: '000400000070000000000000070700000800070250000000a0090050ff900ffff00efff00f0f660fffff0f6ff9090066f00a20f0ff400ebbf06e1bb00fefff0b0b0c0ffbcf0f92fff98ff0fffff00c33f0cf00000ff3000ffff00ff15f0ff77f068fe0faedd00ffff00effff0fcf00000f000ff26f09077f008f0050fff00b00f02eeeeeffffff0effe00feeff09077fe08f90f0f1100b00f0ef1100ffefff001f000f000009077ff709e0fafdd00ffff0fed1200f0f020fffff0fafff09077fff09f032fbf00c33f03ef1000f0f020ccfc00faccf0f077fff0960bbaec00800f00ef10f0f05020f44d00fa44f0f07ff839900ff9fd00ffff00e6f000ff0920f99e006a99f09d7ff00f40002c070077770060f000f70700f777000a77f03f037',
  },
  {
    key: 'laceration',
    field: 'laceration',
    labelZh: '裂伤目标伤害增加',
    expectPercent: true,
    aspect: 8.682,
    hex: 'fff6f00cf0000666600666600f0f00066f660f09400400007d0ff00afff00ffff00ecff00f4fff0fbfbf0fffff0a20fffefff009fee00b00f0ff00000feeee03040e0ff05f0ff7eff0fff05010000eb0f03f00000ffd000fefe00ff45f0ff77f0d25f0f00a000ffff01effff0f4f00033f400ffbdf09077fc693b0f0fff00500f02e6766ffffff0efff00fcfff09077ff6f660f0bdf00d66f0ff01609f8f99066f660f466609077fbffbf05010f00ffff0fef1000f0f020bbfbb0fabbf0a077f1fe1f05060f00b00f00ef1010f0f020ffff00fa61f0f078fef0f9050f0f00b00f00ef10f0f02020f11f00fa11f0f07ff4ff9f054bbf00ffff00e4f000ff0b20fbbe004abbf0fd7ff0f60605009600666f00e0f000f60f00f66d000a66f03f036',
  },
  {
    key: 'divineFire',
    field: 'divineFire',
    labelZh: '神火目标伤害增加',
    expectPercent: true,
    aspect: 8.682,
    hex: '700f000060000666600666600f0f00066f660f0940040000600f0000f0000ffff00ecff00f4fff0fffff0fffff0900fff8fff0f0f0f00b00f0ff00000feeee03040e0ffe5f0ff7eff8fff0f0f0f00b00f0ff00000ff0000fefe00ff45f0ff77f08ffd01af0c00ffff01effff0f4f00044f400ffbdf09077fc5fff004f0400500f02e6766fffff90efff00fffff09077fffffb000f4000d66f0ff01609f9f99066f660f466209077ffbff8001ec000ffff0fef1b00f0f020bbfbb0fabbf0a077f70fff00f0f000b00f0cef1010f0f020ffff00fa61f0f078f701f100f05e00b00f00ef10f0f02020ffff00fa11f0f07ff700f00fb00f00ffff00eff040ff0b20fbbe004abbf0fd7ff700f006000600666f00e0f000ff0f10f66d000a66f03f03b',
  },
  {
    key: 'moveSpeed',
    field: 'moveSpeed',
    labelZh: '移动速度',
    expectPercent: false,
    aspect: 4.318,
    hex: '0066009600000666600f00000060000e8000000004ff60007ffd08ffffb00ffff00f00000bf1effffff400ffffffffff0ef06fa05fa0000000fffff000fe000ff00000f61f600f700ef017a5eb00000000fffff00010ceeffee300ffffeeefee7fff04ff40004ffffd0f01f00bb1ef4ff4f400f74f844f940ff46fff600018fd651f01f00ff1ef9ff9f400f50fb99f700ffb00ffffd003f0502f01f000f18effff9200f5000000007ffb08fbbfe006e2f02f01f000f104ffff1000f5affffff0eef0fffa6f000fc0fd3e01f000f1ef2feef300f59f709fe017f0116ff1004ffefffe01f00dfee30d30c000f50afeef1007f05bfb30001fd44fffbff00ffffbbbbbb30bf0beffffbb07f0fc400000000007e1ff600606effffff40494f96046fb',
  },
  {
    key: 'moveSpeedCap',
    field: 'moveSpeedCap',
    labelZh: '移动速度上限',
    expectPercent: false,
    aspect: 6.545,
    hex: '0660600006600000060066000000f000000ff00006606660ffb4fff00ff000000f0ffff00fffffff000ff0000ff0fbffef0f00f00000fff00f00ff000f0f00f0000ff0000ff0f00f0f010e100000fff0010effe00fefeefe000ff0000ff0feeffff0ff00fffb40f0bb0ffff00f4f44f4000ffff00ff0f44f6f6ff9006f6600f06f0ff9f00f0f99f0000ff6600ff0f99f0f60fff00f00f0f00f0ffff00f000000000ff0000ff0ff99ffb4fbf00fb0f0f00f04ff400f0ffff0000ff0000f00ff0fff0ff1f01f1ff0f00f0ffef00f0f0ff0000ff0000ff0f0fe1f01ff10fffff0f00f0110100f0fef10000ff0000ff0f0f00f0bf4004f4ffbf0bffbbbb00fbfffb00fffffff0f40ff4f0f0f000000066ff0006ffff006f606f6066666660f00f606',
  },
  {
    key: 'petAtk',
    field: 'petAtk',
    labelZh: '攻击力',
    expectPercent: false,
    aspect: 3.136,
    hex: '6666600ff00000000000000ff00000000000000ff0000000fffff03ffd444420024444dffd4444200000003ff00000003ffe01dfffffffa009eeeeffffeeee9000ffffffffffffff0af706ff511ff3100000001ff1000000003fffffffffffff0af70fff400ff1000000009ff9000000000000df70000ef30af706efb09f80003ffffffffffffff3000000df40000ef30af7000bf6bf50000000007ff7000000000003ef40000ef30aff4204fffb000002f7000ff0007fa0000008fb00000ef34ffff905ffff10000af7000ff0007fa00001fffa00000ef3ffff2eefffffe1000afe000ff000efa0001eff3000006ff34100bffc102fff200affffffffffffa000fff2000ffffff30000066000003600006666666666af400066000001666640',
  },
  {
    key: 'xenoSyncRate',
    field: 'xenoSyncRate',
    labelZh: '异宠同步率',
    expectPercent: true,
    aspect: 5.364,
    hex: '56666660000004e000006666666600000da00000000a7000bfbbbbf100444ff84400ffffffff000f0dfff500ffffffffbf1111f100feeeefef00f000000f000f0dfee400feefefefbffffffe00f0340f0f00f5eeee0f000f0db00000f0d9cabbbf44444e7000fc2fb000f144440f00ffeffcbb0049fff0f35f99999f40ffffffff00f099990f00666ef66600170f86e0099999990000f9f3f700f0ffff0f00060df01000ffffeffd04f30fa00003f0f4f500f0f00f0f002f7df3f500b0bfcb08ffffffff900cc0ffd000f0f11f0f00fe0cfff001111ff11114f11ff1104ffef70e00f0ffff0f00100cff1009ffffffff0cf00f8000fffffbbf00f00002bf00bbffb10000444f54445d200f8000f110ffff00f00003fe00ff66000000000f2000',
  },
];
