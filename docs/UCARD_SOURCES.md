# U 卡图鉴采集记录

2026-12-26 补入 68 张卡面，覆盖 51 个品牌，其中 49 个品牌首次收录。原图鉴中的 Infini 和 KAST 增加了新款式。U 卡从 72 张增至 140 张，全部卡面从 216 张增至 284 张。

## 如何核对

在 [图鉴数据](../src/catalog.json) 中按 `collectedAt` 等于 `2026-12-26` 且 `type` 等于 `crypto` 查找本批记录。同日另收录了两张菲律宾 Maya Bank 信用卡，归在银行卡下，图鉴共 286 张。`image` 指向 [本地卡面](../public/cards/)，`source` 是对应图片地址，`providerSource` 指向品牌产品或帮助页面。沿用图鉴惯例，`issuer` 用于显示和搜索品牌，`global` 用于未指定单一市场的卡面。两者均不说明实际发卡银行或当地申请资格。

22 张采用官网提供的正面图，44 张来自 [CardFi](https://card.lengziyu.cn/cards)，2 张来自 [UCard](https://www.ucardapp.com/en/cards)。第三方参考图可能与手上的不同批次或地区版本有差异。卡面用于辨认和收藏，版权归属见 [第三方素材说明](../THIRD_PARTY_NOTICES.md)。

## 论坛线索

下表按首次核对的品牌或系列分组。讨论仅提供线索，各款图案和卡组织另按产品资料与图片核对。联名卡按卡面显示的品牌和系列区分。

| 来源 | 关联品牌或系列 |
| --- | --- |
| [LINUX DO · 玩 U 卡的成果](https://linux.do/t/topic/3359551) | Cashi、Ethena Pay |
| [LINUX DO · DogPay](https://linux.do/t/topic/999179)、[MPChat](https://linux.do/t/topic/2473003)、[Tevau](https://linux.do/t/topic/2390034) | DogPay、MPChat、Tevau 绿色商务款、黑金款和金色款 |
| [NodeSeek · YPT](https://www.nodeseek.com/post-271823-1)、[V2EX · U 卡讨论](https://global.v2ex.com/t/1231273) | YPT、UPay |
| [LINUX DO · DPT Oxygen](https://linux.do/t/topic/3330872?page=3)、[UR](https://linux.do/t/topic/2564315)、[Kem](https://linux.do/t/topic/3339588) | DPT Oxygen 和 Obsidian、UR 和 [TopNod 联名款](https://ur.app/blog/announcements/ur-topnod)、Kem Digital |
| [LINUX DO · 卡商讨论](https://linux.do/t/topic/2846612)、[Infini](https://linux.do/t/topic/3236179?page=6)、[PayFun](https://linux.do/t/topic/2611389) | XPlace、Tuyo、Lava、Infini Lite Plus、PayFun EasyGo |
| [LINUX DO · Jupiter](https://linux.do/t/topic/2103969)、[Reddit · r/defi 卡片讨论](https://www.reddit.com/r/defi/comments/1vmc6ty/all_of_the_crypto_cards_in_2026_do_you_use_any_of/) | Jupiter、SolCard、SwissBorg、Bleap、Exa、Zypto、Cypher |
| [Reddit · Pulsar](https://www.reddit.com/r/defi/comments/1yskhp7/6_crypto_cards_one_issuer_and_suddenly_none_of/)、[Mercuryo Spend](https://www.reddit.com/r/Crypto_donut/comments/1k6dqxl) | Pulsar Money Free 和 Pro、Mercuryo × Ledger |
| [BitcoinTalk · 加密支付卡汇总及更新记录](https://bitcointalk.org/index.php?topic=5473572.0) | KAST、Gnosis Pay、Phantom Cash、Phemex、Bit.Store、Bit2Me、Based、Brighty、Cryptomus、Deblock、Decaf、Fizen、GoMining、xPortal、Spritz、Airtm、ARQ、Bitstack、Bitwala、Blackcatcard、Fiwind、Kontigo、Lava、MiniPay、Morse |

## X 原帖

通过 X 公开嵌入接口核对了下列账号发布的内容。原帖对应产品或系列，各款图源单列在图鉴数据里。

| 发布方 | 帖子 | 产品资料 |
| --- | --- | --- |
| Jupiter | [Jupiter Card](https://x.com/JupiterExchange/status/2029612638653812973) | [Jupiter Spend](https://docs.jup.ag/user-docs/global/spend) |
| Ethena | [Ethena Pay](https://x.com/ethena/status/2094757121959280641) | [Ethena Pay](https://pay.ethena.fi/) |
| Phantom | [Phantom Cash](https://x.com/phantom/status/1973035201950617617) | [Phantom Cash](https://phantom.com/cash) |
| KAST | [Pengu Card](https://x.com/KASTxyz/status/2036528472571470291) | [Pengu](https://www.kast.xyz/en/cards/pudgy-penguins)、[Solana](https://www.kast.xyz/en/cards/solana)、[Bitcoin](https://www.kast.xyz/en/cards/bitcoin) |
| Gnosis Pay | [Gnosis Card](https://x.com/gnosispay/status/1758838718201290813) | [原版卡服务变更](https://help.gnosispay.com/articles/8169303866) |
| TON | [Tonhub Visa](https://x.com/ton_blockchain/status/1854577800407032049) | [Tonhub](https://www.tonhub.com/) |
| Payy | [Payy Card](https://x.com/payy_link/status/1953093856326762639) | [与 Rain 合作的说明](https://payy.network/blog/payy-partners-with-rain) |

## 取舍

- 保留有明确款式差异的系列。KAST 的金色卡分别使用 K、Solana 和比特币标志。原有 MEXC 全球黑金卡与候选图片相同，沿用原记录。
- [Cypher](https://www.cypherhq.io/)、[Bitwala](https://bitwala.com/blog/bitwala-is-closing-down) 和 [Gnosis Pay 原版卡](https://help.gnosispay.com/articles/8169303866) 按官方服务变更说明标记为历史款，供已有持卡人识别。
- 未纳入带完整卡号的样图、仅有概念图的产品，以及难以判断对应卡组织的多卡型宣传图。Roogoo 的[卡型说明](https://help.roogoo.com/en/articles/12265376-roogoo-card-introduction)列出多种网络，本次找到的通用图无法区分具体款式。
