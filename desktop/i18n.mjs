import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const MESSAGES = {
  'zh-CN': {
    'nav.aria': '看板视图',
    'nav.overview': '概览',
    'nav.requests': '请求',
    'nav.quota': '额度',
    'nav.settings': '设置',

    'entry.updateReady': 'Codex Powertools · 软件更新可用',

    'home.trend': '趋势',
    'home.sourceAria': '统计来源',
    'home.sourceCurrent': '当前环境',
    'home.sourceTotal': '本机总用量',
    'home.sourceAccount': '账户总用量',
    'home.accountTokensReported': '已报告 Token',
    'home.accountActiveDays': '已记录活跃天数',
    'home.peakDailyTokens': '单日峰值（累计）',
    'home.longestRunningTurnSec': '最长任务（累计）',
    'home.currentStreakDays': '当前连续活跃',
    'home.longestStreakDays': '最长连续活跃',
    'home.accountSnapshot': '账户统计 · UTC · {date}',
    'home.accountStale': '账户缓存 · UTC · {date}',
    'home.accountLoading': '正在获取账户统计',
    'home.accountUnavailable': '账户统计不可用',
    'home.accountUnknown': '{date} · 未报告',
    'home.accountDetail': '{date} · {tokens} Tokens',
    'home.accountPartialDetail': '{date} · 已报告 {tokens} Tokens（部分）',
    'home.accountIncomplete': '日桶未完全覆盖累计',
    'home.accountNoBuckets': '暂无已报告日用量',
    'home.localDashboard': '账户完整看板',
    'home.issueCounts': '无效行 {invalidLines} · 不可读 {unreadable} · 不支持 {unsupported} · 旧分支 {legacyForks}',
    'home.totalSnapshot': '本机总用量 · {time}',
    'home.peak': '峰值 {value}',
    'home.projects': '全部项目',
    'home.projectFilter': '筛选项目',
    'home.all': '全部',
    'home.last30': '30 天',
    'home.last7': '7 天',
    'home.sessions': '会话数',
    'home.activeDays': '活跃天数',
    'home.responses': '响应次数',
    'home.tokens': 'Token 总量',
    'home.cacheHit': '缓存命中率',
    'home.topModel': '最常用模型',
    'home.activity': '近 26 周活动',
    'home.detail': '{date} · {tokens} Tokens · {responses} 次响应',
    'home.snapshot': '本机统计 · {time}',
    'home.dashboard': '完整看板',
    'home.noQuota': '暂无快照',
    'home.loading': '正在后台读取本机历史记录…',
    'home.retry': '暂时无法读取历史记录，稍后自动重试',
    'home.empty': '所选范围内暂无用量记录',

    'overview.usageScopeAria': '用量统计范围',
    'overview.usageCurrentOnline': '当前在线用量',
    'overview.usageCurrentOffline': '当前离线用量',
    'overview.usageTotal': '本机总用量',
    'overview.usageAccount': '账户总用量',
    'overview.account.title': '账户用量分析',
    'overview.account.rangeAria': '账户统计时段',
    'overview.account.all': '累计',
    'overview.account.last90': '90 天',
    'overview.account.last30': '30 天',
    'overview.account.last7': '7 天',
    'overview.account.lifetimeTokens': '账户累计 Token',
    'overview.account.reportedTokens': '已报告 Token',
    'overview.account.lifetimeDetail': '账户提供的累计 Token',
    'overview.account.reportedRangeDetail': '仅合计该范围内已报告的日桶',
    'overview.account.activeDays': '已记录活跃日',
    'overview.account.activeDaysDetail': '已报告且 Token 大于零的日期',
    'overview.account.peakDailyTokens': '单日峰值（累计）',
    'overview.account.longestTurn': '最长任务（累计）',
    'overview.account.currentStreak': '当前连续活跃',
    'overview.account.longestStreak': '最长连续活跃',
    'overview.account.lifetimeMetric': '账户累计指标',
    'overview.account.timeline': '每日 Token 用量（最多 365 天）',
    'overview.account.trend': 'Token 趋势（最多 30 个区间）',
    'overview.account.daily': '每日已报告用量',
    'overview.account.reportedDays': '已报告 {count} 天',
    'overview.account.date': '日期（UTC）',
    'overview.account.tokens': 'Tokens',
    'overview.account.status': '状态',
    'overview.account.reported': '已报告',
    'overview.account.dayUnknown': '{date} · 未报告',
    'overview.account.dayTokens': '{date} · {tokens} Tokens',
    'overview.account.binUnknown': '{start} – {end} · 未报告',
    'overview.account.binTokens': '{start} – {end} · {tokens} Tokens{partial}',
    'overview.account.partialSuffix': '（部分）',
    'overview.account.coverage': '数据范围 {start} 至 {end} · 共 {count} 个日桶',
    'overview.account.reconciled': '日桶合计与累计 Token 一致',
    'overview.account.incomplete': '日桶合计与累计 Token 不一致',
    'overview.account.live': '账户数据已更新',
    'overview.account.stale': '连接失败，显示缓存数据',
    'overview.account.loading': '正在获取账户数据',
    'overview.account.unavailable': '账户数据不可用',
    'overview.account.noDaily': '暂无已报告日用量',
    'overview.account.noData': '暂无账户统计',
    'overview.account.note': '来源：Codex App Server account/usage/read。账户日期按 UTC。缺失日桶保留为“未报告”，不填充为零。该接口不提供项目、模型和逐请求明细。',
    'overview.periodAria': '统计时段',
    'overview.period.quotaWeek': '本轮周额度',
    'overview.period.today': '今天',
    'overview.period.rolling': '近 24 小时',
    'overview.period.week': '本周',
    'overview.period.month': '本月',
    'overview.period.last30': '近 30 天',
    'overview.period.custom': '自定义',
    'overview.customDateAria': '自定义统计日期，{range}',
    'overview.datePickerAria': '自定义统计日期',
    'overview.prevMonth': '上个月',
    'overview.monthAria': '月份',
    'overview.yearAria': '年份',
    'overview.nextMonth': '下个月',
    'overview.selectDateAria': '选择日期',
    'overview.pickStartDate': '选择开始日期',
    'overview.pickEndDate': '选择结束日期',
    'overview.usageReportAria': '用量统计',

    'overview.tile.responses': '已记录响应',
    'overview.tile.responsesDetail': '按响应 ID 去重',
    'overview.tile.totalTokens': '总 Tokens',
    'overview.tile.tokensDetail': '输入 {input} · 输出 {output}',
    'overview.tile.cacheHit': '输入缓存命中率',
    'overview.tile.cachedDetail': '{cached} 缓存 Tokens',

    'overview.heatmapTitle': 'Token 用量热力图',
    'overview.scaleAria': '活动强度色阶',
    'overview.scaleLess': '少',
    'overview.scaleMore': '多',
    'overview.calendarAria': '分时活动',
    'overview.granularity': '每格约 {value} {unit}',
    'overview.heatTip': '{interval} · {tokens} Tokens',
    'overview.unit.day': '天',
    'overview.unit.hour': '小时',
    'overview.unit.minute': '分钟',
    'overview.unit.second': '秒',
    'overview.unit.ms': '毫秒',

    'overview.modelsTitle': '模型用量分布',
    'overview.sortedByTokens': '按 Tokens 排序',
    'overview.tokensLabel': 'Tokens',
    'overview.otherModels': '其他模型',
    'overview.moreModelsAria': '查看其余模型',
    'overview.emptyModels': '这段时间没有模型用量记录。',
    'overview.quotaSnapshotTitle': '额度快照',
    'overview.projectsTitle': '项目用量',
    'overview.projectLegendAria': '模型配色',
    'overview.moreProjectsAria': '查看其余项目用量',
    'overview.emptyProjects': '这段时间没有项目用量记录。',
    'overview.projectBreakdownItem': '{name} {tokens} Tokens',
    'overview.listSeparator': '，',
    'overview.modelStatsTitle': '模型数据',
    'overview.moreModelStatsAria': '查看其余模型数据',

    'table.model': '模型',
    'table.requests': '请求次数',
    'table.input': '输入',
    'table.cacheHit': '缓存命中',
    'table.output': '输出',
    'table.totalTokens': '总 Tokens',
    'table.time': '时间',
    'table.modelThread': '模型 / 会话',
    'table.cacheRead': '缓存读取',
    'table.hitRate': '命中率',

    'requests.sectionAria': '请求记录',
    'requests.searchPlaceholder': '搜索请求、会话或模型',
    'requests.searchAria': '搜索请求',
    'requests.filterModelAria': '筛选模型',
    'requests.filterThreadAria': '筛选会话',
    'requests.filterCacheAria': '筛选缓存状态',
    'requests.allModels': '全部模型',
    'requests.allThreads': '全部会话',
    'requests.allRecords': '全部记录',
    'requests.cacheDrop': '缓存骤降',
    'requests.emptyFiltered': '没有符合筛选条件的请求。',
    'requests.emptyAll': '近 31 天尚无带响应 ID 的请求记录。',
    'requests.prevPage': '上一页',
    'requests.nextPage': '下一页',
    'requests.pagerRange': '近 31 天 · {start}–{end} / {total} 条',
    'requests.pagerEmpty': '近 31 天 · {total} 条',

    'quota.sectionAria': '额度快照',
    'quota.window5h': '5 小时额度',
    'quota.windowWeekly': '每周额度',
    'quota.windowMinutes': '{minutes} 分钟额度',
    'quota.windowGeneric': '额度窗口',
    'quota.remaining': '剩余 {percent}%',
    'quota.remainingAtSample': '采样时剩余 {percent}%',
    'quota.remainingAria': '{title}剩余比例',
    'quota.resetsAt': '重置于 {time}',
    'quota.expiredAt': '已过重置时间 · {time}',
    'quota.noResetTime': '未提供重置时间',
    'quota.sampledAt': '采样于 {time}',
    'quota.syncedAt': '同步于 {time}',
    'cycle.title': '自动开启下一轮 5 小时额度',
    'cycle.desc': '到期后使用当前订阅发送一次临时请求，会消耗少量额度。需保持桌面应用和 Powertools 运行。',
    'cycle.unavailable': '等待当前账号的 5 小时额度数据',
    'cycle.offline': '需要在线桌面应用和后台监控',
    'cycle.scheduled': '下次检查：{time}',
    'cycle.account': 'CLI 与桌面账号不一致',
    'cycle.blocked': '订阅额度暂不可用，已暂停请求',
    'cycle.sent': '已发送，下次检查：{time}',
    'cycle.unconfirmed': '已尝试，尚未确认新窗口',
    'cycle.error': '无法连接 Codex CLI 或完成请求',
    'cycle.storage': '无法保存设置',
    'quota.empty': '本机日志尚无额度采样。',

    'footer.currentOnline': '当前在线日志快照',
    'footer.currentOffline': '当前离线日志快照',
    'footer.total': '本机日志快照（含预览记录）',
    'footer.account': '账户统计快照',
    'footer.partial': '部分记录已跳过',

    'common.unknownModel': '未知模型',
    'common.unknownProject': '未知项目',

    'settings.sectionAria': '设置',
    'settings.language.title': '界面语言',
    'settings.language.desc': '默认跟随 Codex 语言，也可以手动指定显示语言。',
    'settings.language.aria': '选择界面语言',
    'settings.language.auto': '跟随 Codex',
    'settings.language.zhCN': '简体中文',
    'settings.language.en': 'English',

    'settings.homeStudio.title': '首页看板',
    'settings.homeStudio.desc': '在 Codex 和 ChatGPT 新会话首页显示本机用量统计和额度快照。',

    'settings.composer.title': '输入框流光',
    'settings.composer.workingTitle': '工作时',
    'settings.composer.desc': '沿输入框边缘显示流光。',
    'settings.composer.optionsAria': '输入框流光选项',
    'settings.composer.palettesAria': '输入框流光配色',
    'settings.composer.speedAria': '输入框流光速度',
    'settings.composer.sample': '给 Codex 发送消息…',
    'settings.composerEffect.title': '输入框动效',
    'settings.composerEffect.idleTitle': '空闲时',
    'settings.composerEffect.enableAria': '启用空闲时动效',
    'settings.composerEffect.desc': '可先预览，再决定是否启用。',
    'settings.composerEffect.selection': '特效',
    'settings.composerEffect.pixels': '像素浪潮',
    'settings.composerEffect.buddy': '终端仔',
    'settings.composerEffect.buddySize': '角色大小',
    'settings.composerEffect.buddyHint': '终端仔要发车啦！等它下车，把鼠标凑近试试。',
    'settings.composerEffect.previewHint': '移动鼠标试试，再悬停到发送按钮上。',

    'settings.sidebar.title': '侧栏会话动效',
    'settings.sidebar.desc': '为侧栏中正在工作的会话显示动效。',
    'settings.sidebar.optionsAria': '侧栏会话动效选项',
    'settings.sidebar.style': '流光样式',
    'settings.sidebar.styleSweep': '底部扫光',
    'settings.sidebar.stylePulseInner': '内发光脉冲',
    'settings.sidebar.stylePulseOutside': '外光晕脉冲',
    'settings.sidebar.palettesAria': '侧栏会话流光配色',
    'settings.sidebar.speedAria': '侧栏会话流光速度',
    'settings.sidebar.sampleTitle': '优化侧栏会话流光与设置面板，这里是示例',
    'settings.sidebar.sampleTime': '刚刚',

    'settings.appearance.palette': '流光配色',
    'settings.appearance.customColors': '自定义色板',
    'settings.appearance.speed': '流光速度',
    'settings.appearance.previewStart': '在工作区预览',
    'settings.appearance.previewStop': '停止预览',
    'settings.appearance.colorStopAria': '色标 {index}',
    'settings.appearance.storageFailed': '当前窗口无法保存设置，已临时应用。',
    'settings.palette.sync': '跟随输入框',
    'settings.palette.accent': 'Codex',
    'settings.palette.gemini': 'Gemini',
    'settings.palette.aurora': '极光',
    'settings.palette.colorful': '炫彩',
    'settings.palette.neon': '霓虹',
    'settings.palette.quota': '额度色',
    'settings.palette.custom': '自定义',

    'settings.powerSlider.title': '滑动块粒子动效',
    'settings.powerSlider.desc': '为模型选择器的滑动块启用渐变光晕与粒子动效。',
    'settings.powerSlider.sampleAria': '滑动块粒子动效示例',
    'settings.powerSlider.effortAria': '推理强度示例',
    'settings.powerSlider.tier0': '低',
    'settings.powerSlider.tier1': '中',
    'settings.powerSlider.tier2': '高',
    'settings.powerSlider.tier3': '超高',
    'settings.powerSlider.fastMode': '极速模式',

    'settings.update.title': '软件更新',
    'settings.update.currentVersion': '当前版本',
    'settings.update.check': '检查更新',
    'settings.update.noticeAvailable': 'Powertools v{version} 可用',
    'settings.update.noticeReady': 'Powertools v{version} 已就绪',
    'settings.update.viewUpdate': '查看更新',
    'settings.update.dismissNotice': '关闭更新通知',
    'settings.update.autoLabel': '自动下载更新',
    'settings.update.autoDesc': '发现新版本后自动在后台下载并校验，应用前仍需确认。',
    'settings.update.download': '下载更新',
    'settings.update.apply': '应用更新',
    'settings.update.updateNow': '点击立即更新',
    'settings.update.confirmRestart': '点击确认重启更新',
    'settings.update.defer': '下次启动时应用',
    'settings.update.restart': '现在重启 Codex',
    'settings.update.restartConfirm': '现在退出并重新打开 Codex？进行中的任务可能中断。',
    'settings.update.devMode': '本地开发模式运行中',
    'settings.update.processing': '正在处理…',
    'settings.update.cancel': '取消',
    'settings.update.notes': 'v{version} 更新日志',
    'settings.update.loadingNotes': '正在加载更新日志…',
    'settings.update.noNotes': '暂无更新日志',
    'settings.update.applying': '正在应用更新…',
    'settings.update.restarting': '正在重启 Codex…',

    'updates.msg.ready': '更新已就绪',
    'updates.msg.available': '有新版本可用',
    'updates.msg.checking': '正在检查更新…',
    'updates.msg.upToDate': '已是最新版本',
    'updates.msg.noReleases': '暂无公开更新',
    'updates.msg.downloading': '正在下载并校验…',
    'updates.msg.validating': '等待新版挂载验证',
    'updates.msg.deferred': '退出 Codex 后将应用更新',
    'updates.msg.applied': '更新已应用',
    'updates.msg.verifyingMount': '正在验证新版挂载',
    'updates.msg.httpError': '更新服务返回 HTTP {status}',
    'updates.msg.tooLarge': '更新文件超过大小限制',
    'updates.msg.signatureInvalid': '发布签名校验失败',
    'updates.msg.manifestInvalid': '发布清单无效',
    'updates.msg.versionInvalid': '版本号无效',
    'updates.msg.nodeTooOld': '需要 Node.js {version} 或更高版本',
    'updates.msg.checksumFailed': '更新包校验失败',
    'updates.msg.packageIncomplete': '更新包内容不完整',
    'updates.msg.invalidPath': '更新包路径无效',
    'updates.msg.recovered': '更新失败，已恢复上一版本：{reason}',
    'updates.msg.reasonExited': '新版在验证完成前退出',
    'updates.msg.reasonTimeout': '新版启动或挂载超时',
    'updates.msg.reasonStopped': '新版在验证完成前停止'
  },
  en: {
    'nav.aria': 'Dashboard views',
    'nav.overview': 'Overview',
    'nav.requests': 'Requests',
    'nav.quota': 'Quota',
    'nav.settings': 'Settings',

    'entry.updateReady': 'Codex Powertools · Update available',

    'home.trend': 'Trends',
    'home.sourceAria': 'Usage source',
    'home.sourceCurrent': 'Current',
    'home.sourceTotal': 'All local',
    'home.sourceAccount': 'Account',
    'home.accountTokensReported': 'Reported tokens',
    'home.accountActiveDays': 'Recorded active days',
    'home.peakDailyTokens': 'Peak day (lifetime)',
    'home.longestRunningTurnSec': 'Longest turn (lifetime)',
    'home.currentStreakDays': 'Current streak',
    'home.longestStreakDays': 'Longest streak',
    'home.accountSnapshot': 'Account · UTC · {date}',
    'home.accountStale': 'Cached account · UTC · {date}',
    'home.accountLoading': 'Loading account usage',
    'home.accountUnavailable': 'Account usage unavailable',
    'home.accountUnknown': '{date} · Not reported',
    'home.accountDetail': '{date} · {tokens} tokens',
    'home.accountPartialDetail': '{date} · {tokens} reported tokens (partial)',
    'home.accountIncomplete': 'Daily coverage incomplete',
    'home.accountNoBuckets': 'No reported daily usage',
    'home.localDashboard': 'Account dashboard',
    'home.issueCounts': 'Invalid lines {invalidLines} · Unreadable {unreadable} · Unsupported {unsupported} · Legacy forks {legacyForks}',
    'home.totalSnapshot': 'All local usage · {time}',
    'home.peak': 'Peak {value}',
    'home.projects': 'All projects',
    'home.projectFilter': 'Filter by project',
    'home.all': 'All',
    'home.last30': '30d',
    'home.last7': '7d',
    'home.sessions': 'Sessions',
    'home.activeDays': 'Active days',
    'home.responses': 'Responses',
    'home.tokens': 'Total tokens',
    'home.cacheHit': 'Cache hit rate',
    'home.topModel': 'Top model',
    'home.activity': 'Last 26 weeks',
    'home.detail': '{date} · {tokens} tokens · {responses} responses',
    'home.snapshot': 'Local usage · {time}',
    'home.dashboard': 'Full dashboard',
    'home.noQuota': 'No snapshot',
    'home.loading': 'Loading local history in the background…',
    'home.retry': 'History unavailable. Retrying shortly…',
    'home.empty': 'No usage in this range',

    'overview.usageScopeAria': 'Usage scope',
    'overview.usageCurrentOnline': 'Current online usage',
    'overview.usageCurrentOffline': 'Current offline usage',
    'overview.usageTotal': 'Total local usage',
    'overview.usageAccount': 'Account usage',
    'overview.account.title': 'Account usage analytics',
    'overview.account.rangeAria': 'Account time range',
    'overview.account.all': 'Lifetime',
    'overview.account.last90': '90 days',
    'overview.account.last30': '30 days',
    'overview.account.last7': '7 days',
    'overview.account.lifetimeTokens': 'Lifetime account tokens',
    'overview.account.reportedTokens': 'Reported tokens',
    'overview.account.lifetimeDetail': 'Lifetime total reported by the account',
    'overview.account.reportedRangeDetail': 'Sum of reported daily buckets in this range',
    'overview.account.activeDays': 'Recorded active days',
    'overview.account.activeDaysDetail': 'Reported dates with more than zero tokens',
    'overview.account.peakDailyTokens': 'Peak day (lifetime)',
    'overview.account.longestTurn': 'Longest turn (lifetime)',
    'overview.account.currentStreak': 'Current streak',
    'overview.account.longestStreak': 'Longest streak',
    'overview.account.lifetimeMetric': 'Lifetime account metric',
    'overview.account.timeline': 'Daily token usage (up to 365 days)',
    'overview.account.trend': 'Token trend (up to 30 intervals)',
    'overview.account.daily': 'Reported daily usage',
    'overview.account.reportedDays': '{count} reported days',
    'overview.account.date': 'Date (UTC)',
    'overview.account.tokens': 'Tokens',
    'overview.account.status': 'Status',
    'overview.account.reported': 'Reported',
    'overview.account.dayUnknown': '{date} · Not reported',
    'overview.account.dayTokens': '{date} · {tokens} tokens',
    'overview.account.binUnknown': '{start} – {end} · Not reported',
    'overview.account.binTokens': '{start} – {end} · {tokens} tokens{partial}',
    'overview.account.partialSuffix': ' (partial)',
    'overview.account.coverage': 'Coverage {start} to {end} · {count} daily buckets',
    'overview.account.reconciled': 'Daily buckets reconcile with lifetime total',
    'overview.account.incomplete': 'Daily buckets do not reconcile with lifetime total',
    'overview.account.live': 'Account data updated',
    'overview.account.stale': 'Connection failed; showing cached data',
    'overview.account.loading': 'Loading account data',
    'overview.account.unavailable': 'Account data unavailable',
    'overview.account.noDaily': 'No reported daily usage',
    'overview.account.noData': 'No account summary available',
    'overview.account.note': 'Source: Codex App Server account/usage/read. Account dates use UTC. Missing daily buckets remain “not reported” and are not filled with zero. This API does not provide project, model, or per-request details.',
    'overview.periodAria': 'Time range',
    'overview.period.quotaWeek': 'Current weekly quota',
    'overview.period.today': 'Today',
    'overview.period.rolling': 'Last 24 hours',
    'overview.period.week': 'This week',
    'overview.period.month': 'This month',
    'overview.period.last30': 'Last 30 days',
    'overview.period.custom': 'Custom',
    'overview.customDateAria': 'Custom date range, {range}',
    'overview.datePickerAria': 'Custom date range',
    'overview.prevMonth': 'Previous month',
    'overview.monthAria': 'Month',
    'overview.yearAria': 'Year',
    'overview.nextMonth': 'Next month',
    'overview.selectDateAria': 'Select date',
    'overview.pickStartDate': 'Select start date',
    'overview.pickEndDate': 'Select end date',
    'overview.usageReportAria': 'Usage statistics',

    'overview.tile.responses': 'Recorded responses',
    'overview.tile.responsesDetail': 'Deduplicated by response ID',
    'overview.tile.totalTokens': 'Total tokens',
    'overview.tile.tokensDetail': 'Input {input} · Output {output}',
    'overview.tile.cacheHit': 'Input cache hit rate',
    'overview.tile.cachedDetail': '{cached} cached tokens',

    'overview.heatmapTitle': 'Token usage heatmap',
    'overview.scaleAria': 'Activity intensity scale',
    'overview.scaleLess': 'Less',
    'overview.scaleMore': 'More',
    'overview.calendarAria': 'Activity over time',
    'overview.granularity': '~{value} {unit} / cell',
    'overview.heatTip': '{interval} · {tokens} tokens',
    'overview.unit.day': 'd',
    'overview.unit.hour': 'h',
    'overview.unit.minute': 'min',
    'overview.unit.second': 's',
    'overview.unit.ms': 'ms',

    'overview.modelsTitle': 'Usage by model',
    'overview.sortedByTokens': 'Sorted by tokens',
    'overview.tokensLabel': 'Tokens',
    'overview.otherModels': 'Other models',
    'overview.moreModelsAria': 'Show remaining models',
    'overview.emptyModels': 'No model usage recorded in this period.',
    'overview.quotaSnapshotTitle': 'Quota snapshot',
    'overview.projectsTitle': 'Usage by project',
    'overview.projectLegendAria': 'Model colors',
    'overview.moreProjectsAria': 'Show remaining projects',
    'overview.emptyProjects': 'No project usage recorded in this period.',
    'overview.projectBreakdownItem': '{name} {tokens} tokens',
    'overview.listSeparator': ', ',
    'overview.modelStatsTitle': 'Model breakdown',
    'overview.moreModelStatsAria': 'Show remaining model stats',

    'table.model': 'Model',
    'table.requests': 'Requests',
    'table.input': 'Input',
    'table.cacheHit': 'Cache hit',
    'table.output': 'Output',
    'table.totalTokens': 'Total tokens',
    'table.time': 'Time',
    'table.modelThread': 'Model / Thread',
    'table.cacheRead': 'Cache read',
    'table.hitRate': 'Hit rate',

    'requests.sectionAria': 'Request logs',
    'requests.searchPlaceholder': 'Search requests, threads, or models',
    'requests.searchAria': 'Search requests',
    'requests.filterModelAria': 'Filter by model',
    'requests.filterThreadAria': 'Filter by thread',
    'requests.filterCacheAria': 'Filter by cache status',
    'requests.allModels': 'All models',
    'requests.allThreads': 'All threads',
    'requests.allRecords': 'All records',
    'requests.cacheDrop': 'Cache drop',
    'requests.emptyFiltered': 'No requests match the current filters.',
    'requests.emptyAll': 'No requests with response IDs in the last 31 days.',
    'requests.prevPage': 'Previous',
    'requests.nextPage': 'Next',
    'requests.pagerRange': 'Last 31 days · {start}–{end} of {total}',
    'requests.pagerEmpty': 'Last 31 days · {total} items',

    'quota.sectionAria': 'Quota snapshots',
    'quota.window5h': '5-hour quota',
    'quota.windowWeekly': 'Weekly quota',
    'quota.windowMinutes': '{minutes}-min quota',
    'quota.windowGeneric': 'Quota window',
    'quota.remaining': '{percent}% left',
    'quota.remainingAtSample': '{percent}% left at sample',
    'quota.remainingAria': '{title} remaining percentage',
    'quota.resetsAt': 'Resets {time}',
    'quota.expiredAt': 'Reset time passed · {time}',
    'quota.noResetTime': 'No reset time provided',
    'quota.sampledAt': 'Sampled {time}',
    'quota.syncedAt': 'Synced {time}',
    'cycle.title': 'Start the next 5-hour window automatically',
    'cycle.desc': 'Send one ephemeral request after reset using your subscription allowance. Keep the desktop app and Powertools running.',
    'cycle.unavailable': 'Waiting for a 5-hour window for this account',
    'cycle.offline': 'Requires the online desktop app and background watcher',
    'cycle.scheduled': 'Next check: {time}',
    'cycle.account': 'CLI and desktop accounts do not match',
    'cycle.blocked': 'Included usage is unavailable. Requests are paused.',
    'cycle.sent': 'Request sent. Next check: {time}',
    'cycle.unconfirmed': 'Request attempted. Waiting for the new window.',
    'cycle.error': 'Could not reach the Codex CLI or complete the request',
    'cycle.storage': 'Could not save this setting',
    'quota.empty': 'No quota samples found in local logs.',

    'footer.currentOnline': 'Current online log snapshot',
    'footer.currentOffline': 'Current offline log snapshot',
    'footer.total': 'Local log snapshot (incl. preview)',
    'footer.account': 'Account usage snapshot',
    'footer.partial': 'Some records skipped',

    'common.unknownModel': 'Unknown model',
    'common.unknownProject': 'Unknown project',

    'settings.sectionAria': 'Settings',
    'settings.language.title': 'Interface language',
    'settings.language.desc': 'Follows Codex automatically by default, or choose a language manually.',
    'settings.language.aria': 'Select interface language',
    'settings.language.auto': 'Follow Codex',
    'settings.language.zhCN': '简体中文',
    'settings.language.en': 'English',

    'settings.homeStudio.title': 'Home Studio',
    'settings.homeStudio.desc': 'Show local usage and quota snapshots on the Codex and ChatGPT new chat pages.',

    'settings.composer.title': 'Composer beam',
    'settings.composer.workingTitle': 'While working',
    'settings.composer.desc': 'Animate a beam along the composer border.',
    'settings.composer.optionsAria': 'Composer beam options',
    'settings.composer.palettesAria': 'Composer beam palette',
    'settings.composer.speedAria': 'Composer beam speed',
    'settings.composer.sample': 'Send a message to Codex…',
    'settings.composerEffect.title': 'Composer effects',
    'settings.composerEffect.idleTitle': 'While idle',
    'settings.composerEffect.enableAria': 'Enable idle composer effects',
    'settings.composerEffect.desc': 'Preview an effect before enabling it.',
    'settings.composerEffect.selection': 'Effect',
    'settings.composerEffect.pixels': 'Pixel Tide',
    'settings.composerEffect.buddy': 'Terminal Buddy',
    'settings.composerEffect.buddySize': 'Buddy size',
    'settings.composerEffect.buddyHint': 'Watch Buddy take a spin, then move closer to say hello.',
    'settings.composerEffect.previewHint': 'Move your pointer around, then hover over the send button.',

    'settings.sidebar.title': 'Sidebar thread effects',
    'settings.sidebar.desc': 'Highlight active working threads in the sidebar with animated glow.',
    'settings.sidebar.optionsAria': 'Sidebar thread effect options',
    'settings.sidebar.style': 'Beam style',
    'settings.sidebar.styleSweep': 'Bottom sweep',
    'settings.sidebar.stylePulseInner': 'Inner pulse',
    'settings.sidebar.stylePulseOutside': 'Outer halo pulse',
    'settings.sidebar.palettesAria': 'Sidebar thread beam palette',
    'settings.sidebar.speedAria': 'Sidebar thread beam speed',
    'settings.sidebar.sampleTitle': 'Refine sidebar beam and settings panel (preview)',
    'settings.sidebar.sampleTime': 'Just now',

    'settings.appearance.palette': 'Palette',
    'settings.appearance.customColors': 'Custom palette',
    'settings.appearance.speed': 'Speed',
    'settings.appearance.previewStart': 'Preview in workspace',
    'settings.appearance.previewStop': 'Stop preview',
    'settings.appearance.colorStopAria': 'Color stop {index}',
    'settings.appearance.storageFailed': 'Unable to save settings in this window; applied temporarily.',
    'settings.palette.sync': 'Match composer',
    'settings.palette.accent': 'Codex',
    'settings.palette.gemini': 'Gemini',
    'settings.palette.aurora': 'Aurora',
    'settings.palette.colorful': 'Colorful',
    'settings.palette.neon': 'Neon',
    'settings.palette.quota': 'Quota',
    'settings.palette.custom': 'Custom',

    'settings.powerSlider.title': 'Power slider particle effects',
    'settings.powerSlider.desc': 'Enable gradient halo and particle effects on the model picker slider.',
    'settings.powerSlider.sampleAria': 'Power slider particle preview',
    'settings.powerSlider.effortAria': 'Reasoning effort preview',
    'settings.powerSlider.tier0': 'Low',
    'settings.powerSlider.tier1': 'Medium',
    'settings.powerSlider.tier2': 'High',
    'settings.powerSlider.tier3': 'Extra high',
    'settings.powerSlider.fastMode': 'Fast mode',

    'settings.update.title': 'Software update',
    'settings.update.currentVersion': 'Current version',
    'settings.update.check': 'Check for updates',
    'settings.update.noticeAvailable': 'Powertools v{version} available',
    'settings.update.noticeReady': 'Powertools v{version} is ready',
    'settings.update.viewUpdate': 'View update',
    'settings.update.dismissNotice': 'Dismiss update notification',
    'settings.update.autoLabel': 'Download updates automatically',
    'settings.update.autoDesc': 'Download and verify new releases in the background; confirmation is still required before applying.',
    'settings.update.download': 'Download update',
    'settings.update.apply': 'Apply update',
    'settings.update.updateNow': 'Click to update now',
    'settings.update.confirmRestart': 'Review restart and update',
    'settings.update.defer': 'Apply on next launch',
    'settings.update.restart': 'Restart Codex now',
    'settings.update.restartConfirm': 'Quit and reopen Codex now? Active tasks may be interrupted.',
    'settings.update.devMode': 'Running in local development mode',
    'settings.update.processing': 'Processing…',
    'settings.update.cancel': 'Cancel',
    'settings.update.notes': 'Release notes for v{version}',
    'settings.update.loadingNotes': 'Loading release notes…',
    'settings.update.noNotes': 'No release notes available',
    'settings.update.applying': 'Applying update…',
    'settings.update.restarting': 'Restarting Codex…',

    'updates.msg.ready': 'Update ready',
    'updates.msg.available': 'New version available',
    'updates.msg.checking': 'Checking for updates…',
    'updates.msg.upToDate': 'Up to date',
    'updates.msg.noReleases': 'No public releases yet',
    'updates.msg.downloading': 'Downloading and verifying…',
    'updates.msg.validating': 'Waiting for new version mount verification',
    'updates.msg.deferred': 'Update will be applied after Codex exits',
    'updates.msg.applied': 'Update applied',
    'updates.msg.verifyingMount': 'Verifying new version mount',
    'updates.msg.httpError': 'Update service returned HTTP {status}',
    'updates.msg.tooLarge': 'Update file exceeds size limit',
    'updates.msg.signatureInvalid': 'Release signature verification failed',
    'updates.msg.manifestInvalid': 'Invalid release manifest',
    'updates.msg.versionInvalid': 'Invalid version number',
    'updates.msg.nodeTooOld': 'Requires Node.js {version} or later',
    'updates.msg.checksumFailed': 'Update package verification failed',
    'updates.msg.packageIncomplete': 'Incomplete update package',
    'updates.msg.invalidPath': 'Invalid update package path',
    'updates.msg.recovered': 'Update failed; restored previous version: {reason}',
    'updates.msg.reasonExited': 'New version exited before verification completed',
    'updates.msg.reasonTimeout': 'New version startup or mount timed out',
    'updates.msg.reasonStopped': 'New version stopped before verification completed'
  }
};

export function normalizeLocale(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/_/g, '-');
  if (!trimmed || /^(?:auto|system|default)$/i.test(trimmed)) return null;
  if (/^zh(?:-[a-z0-9]+)*$/i.test(trimmed)) return 'zh-CN';
  return 'en';
}

export function extractCodexLocale(data) {
  if (!data || typeof data !== 'object') return null;
  const atom = data['electron-persisted-atom-state'];
  const candidates = [
    data.localeOverride,
    data['locale-override'],
    data.locale,
    atom?.localeOverride,
    atom?.['locale-override'],
    atom?.locale
  ];
  for (const value of candidates) {
    const normalized = normalizeLocale(value);
    if (normalized) return normalized;
  }
  return null;
}

export async function readCodexLocale(codexHome) {
  if (!codexHome) return null;
  try {
    const raw = await readFile(path.join(codexHome, '.codex-global-state.json'), 'utf8');
    return extractCodexLocale(JSON.parse(raw));
  } catch {
    return null;
  }
}

// Runs inside the Codex Electron renderer. Keep self-contained (no module-scope references).
export function installI18n(messages, initialHostLocale) {
  const storageKey = 'codex-powertools.language.v1';
  const listeners = new Set();

  function normalize(raw) {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim().replace(/_/g, '-');
    if (!trimmed || /^(?:auto|system|default)$/i.test(trimmed)) return null;
    if (/^zh(?:-[a-z0-9]+)*$/i.test(trimmed)) return 'zh-CN';
    return 'en';
  }

  function loadPreference() {
    try {
      const value = localStorage.getItem(storageKey);
      if (value === 'auto' || value === 'zh-CN' || value === 'en') return value;
    } catch {}
    return 'auto';
  }

  function detectUiLocale() {
    if (typeof document === 'undefined') return null;
    const rail = document.querySelector?.('[data-app-navigation-rail]') ?? document.querySelector?.('#app-shell-sidebar');
    if (!rail) return null;
    const buttons = rail.querySelectorAll?.('[data-sidebar-destination]') ?? [];
    let hasCjk = false;
    let hasLatin = false;
    for (const btn of buttons) {
      if (btn.id === 'codex-powertools-entry') continue;
      const samples = [
        btn.getAttribute?.('aria-label'),
        btn.getAttribute?.('title'),
        btn.textContent
      ];
      for (const sample of samples) {
        const text = typeof sample === 'string' ? sample.trim() : '';
        if (!text) continue;
        if (/[\u3400-\u9fff]/.test(text)) hasCjk = true;
        else if (/[A-Za-z]{2,}/.test(text)) hasLatin = true;
      }
    }
    if (hasCjk) return 'zh-CN';
    if (hasLatin) return 'en';
    return null;
  }

  let preference = loadPreference();
  let hostLocale = normalize(initialHostLocale);

  function resolveLocale() {
    if (preference !== 'auto') return preference;
    const uiLocale = detectUiLocale();
    if (uiLocale) return uiLocale;
    if (hostLocale) return hostLocale;
    const htmlLang = typeof document !== 'undefined' ? normalize(document.documentElement?.lang) : null;
    if (htmlLang) return htmlLang;
    const navLang = typeof navigator !== 'undefined'
      ? normalize(navigator.languages?.[0] || navigator.language)
      : null;
    if (navLang) return navLang;
    return 'en';
  }

  let currentLocale = resolveLocale();

  function notify() {
    for (const fn of listeners) fn(currentLocale, preference);
  }

  function sync() {
    const next = resolveLocale();
    if (next === currentLocale) return false;
    currentLocale = next;
    notify();
    return true;
  }

  function setHostLocale(nextRaw) {
    const nextHost = normalize(nextRaw);
    if (nextHost === hostLocale) return false;
    hostLocale = nextHost;
    return sync();
  }

  function setPreference(nextPref) {
    const valid = nextPref === 'zh-CN' || nextPref === 'en' ? nextPref : 'auto';
    let saved = true;
    try { localStorage.setItem(storageKey, valid); }
    catch { saved = false; }
    const prefChanged = valid !== preference;
    preference = valid;
    const localeChanged = sync();
    if (prefChanged && !localeChanged) notify();
    return { saved, changed: prefChanged || localeChanged };
  }

  function t(key, params) {
    const table = messages?.[currentLocale] || messages?.en || messages?.['zh-CN'] || {};
    const fallback = messages?.en || messages?.['zh-CN'] || {};
    let text = Object.hasOwn(table, key) ? table[key]
      : Object.hasOwn(fallback, key) ? fallback[key]
      : key;
    if (params) {
      text = text.replace(/\{(\w+)\}/g, (_, name) => (params[name] ?? ''));
    }
    return text;
  }

  function translateUpdateMessage(info) {
    if (!info) return '';
    if (info.messageKey) return t('updates.msg.' + info.messageKey, info.messageParams);
    const raw = info.message || '';
    if (!raw || currentLocale === 'zh-CN') return raw;
    const directMap = {
      '更新已就绪': 'updates.msg.ready',
      '有新版本可用': 'updates.msg.available',
      '正在检查更新…': 'updates.msg.checking',
      '已是最新版本': 'updates.msg.upToDate',
      '暂无公开更新': 'updates.msg.noReleases',
      '正在下载并校验…': 'updates.msg.downloading',
      '等待新版挂载验证': 'updates.msg.validating',
      '退出 Codex 后将应用更新': 'updates.msg.deferred',
      '更新已应用': 'updates.msg.applied',
      '正在验证新版挂载': 'updates.msg.verifyingMount',
      '更新文件超过大小限制': 'updates.msg.tooLarge',
      '发布签名校验失败': 'updates.msg.signatureInvalid',
      '发布清单无效': 'updates.msg.manifestInvalid',
      '版本号无效': 'updates.msg.versionInvalid',
      '更新包校验失败': 'updates.msg.checksumFailed',
      '更新包内容不完整': 'updates.msg.packageIncomplete',
      '更新包路径无效': 'updates.msg.invalidPath'
    };
    if (Object.hasOwn(directMap, raw)) return t(directMap[raw]);
    let match = raw.match(/^更新服务返回 HTTP (\d+)$/);
    if (match) return t('updates.msg.httpError', { status: match[1] });
    match = raw.match(/^需要 Node\.js ([^\s]+) 或更高版本$/);
    if (match) return t('updates.msg.nodeTooOld', { version: match[1] });
    match = raw.match(/^更新失败，已恢复上一版本：(.+)$/);
    if (match) {
      const reasonMap = {
        '新版在验证完成前退出': 'updates.msg.reasonExited',
        '新版启动或挂载超时': 'updates.msg.reasonTimeout',
        '新版在验证完成前停止': 'updates.msg.reasonStopped'
      };
      const reason = Object.hasOwn(reasonMap, match[1]) ? t(reasonMap[match[1]]) : match[1];
      return t('updates.msg.recovered', { reason });
    }
    return raw;
  }

  function applyDom(root) {
    if (!root?.querySelectorAll) return;
    for (const el of root.querySelectorAll('[data-i18n]')) {
      el.textContent = t(el.dataset.i18n);
    }
    for (const el of root.querySelectorAll('[data-i18n-aria]')) {
      el.setAttribute('aria-label', t(el.dataset.i18nAria));
    }
    for (const el of root.querySelectorAll('[data-i18n-placeholder]')) {
      el.setAttribute('placeholder', t(el.dataset.i18nPlaceholder));
    }
    for (const el of root.querySelectorAll('[data-i18n-title]')) {
      el.setAttribute('title', t(el.dataset.i18nTitle));
    }
  }

  const onStorage = event => {
    if (event.key !== storageKey && event.key !== null) return;
    const nextPref = loadPreference();
    const prefChanged = nextPref !== preference;
    preference = nextPref;
    const localeChanged = sync();
    if (prefChanged && !localeChanged) notify();
  };
  const onLanguageChange = () => { sync(); };
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('storage', onStorage);
    window.addEventListener('languagechange', onLanguageChange);
  }

  const compactChinese = new Intl.NumberFormat('zh-CN', { notation:'compact', maximumFractionDigits:2 });
  const exactEnglish = new Intl.NumberFormat('en-US');
  return {
    formatCount(value, english = exactEnglish.format) {
      if (value == null) return '—';
      if (currentLocale !== 'zh-CN') return english(value);
      return value < 10000 ? String(value) : compactChinese.format(value);
    },
    formatNumericDate(value, precision = 'second') {
      const date = new Date(value);
      const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('/');
      if (precision === 'day') return day;
      return day + ' ' + date.toTimeString().slice(0, precision === 'minute' ? 5 : 8);
    },
    get locale() { return currentLocale; },
    get intlLocale() { return currentLocale === 'zh-CN' ? 'zh-CN' : 'en-US'; },
    get preference() { return preference; },
    t,
    translateUpdateMessage,
    applyDom,
    sync,
    setHostLocale,
    setPreference,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    dispose() {
      listeners.clear();
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('storage', onStorage);
        window.removeEventListener('languagechange', onLanguageChange);
      }
    }
  };
}
