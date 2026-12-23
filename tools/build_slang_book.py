# -*- coding: utf-8 -*-
"""
生成第 6 本独立词书 js/books/slang.js (id: slang, 名称: 俚语与粗口)。
- 内置 ~180 个真实高频口语/俚语/粗口词条
- 音标优先从 raw_dicts/ecdict.csv 核对补全, 没有则用内置音标
- 扫描现有 5 本词书, 跳过已收录单词并打印跳过列表
- 若 js/lemma-map.js 存在, 追加常见变形映射 (仅保留不在主词书中的变形)
- 更新 index.html 引入 slang.js, 并把 lemma-map.js 版本号改为 ?v=2
"""
import csv
import io
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BOOKS_DIR = os.path.join(ROOT, "js", "books")
ECDICT = os.path.join(ROOT, "raw_dicts", "ecdict.csv")
LEMMMA = os.path.join(ROOT, "js", "lemma-map.js")
INDEX = os.path.join(ROOT, "index.html")

# ---------------------------------------------------------------- 词条数据
# (word, phonetic, meaning, sentence, sentenceCn, related, antonyms)
RAW = [
    # ============ 一、粗口与情绪/骂人词 ============
    ("fuck", "/fʌk/", "v./int. [粗] 操；去他的；n. 一点点", "Fuck this, I'm going home.", "操，我不干了，回家。", ["fucking", "fuckin"], []),
    ("fucking", "/ˈfʌkɪŋ/", "adj./adv. [粗] 该死的；非常（强调语气）", "That's fucking amazing!", "这他妈太棒了！", ["fuck"], []),
    ("fuckin", "/ˈfʌkɪn/", "adj./adv. [粗] 该死的（fucking 的口语吞音）", "Get the fuckin' car out.", "把那辆破车弄出去。", ["fuck", "fucking"], []),
    ("shit", "/ʃɪt/", "n./int. [粗] 屎；垃圾；混蛋；去他的", "This shit tastes awful.", "这玩意儿难喝死了。", ["shitty", "bullshit"], []),
    ("shitty", "/ˈʃɪti/", "adj. [粗] 烂的；糟糕透顶的", "I had a shitty day at work.", "我今天上班糟透了。", ["shit"], []),
    ("bullshit", "/ˈbʊlʃɪt/", "n./int. [粗] 胡说八道；扯淡", "That's total bullshit.", "纯属扯淡。", ["shit", "crap"], []),
    ("bastard", "/ˈbæstəd/", "n. [粗] 混蛋；私生子；王八蛋", "That poor bastard needs help.", "那可怜的家伙需要帮忙。", ["asshole", "scumbag"], []),
    ("asshole", "/ˈæshoʊl/", "n. [粗] 混蛋；屁股", "Don't be such an asshole.", "别这么混蛋。", ["bastard", "jackass", "arse"], []),
    ("arsehole", "/ˈɑːshoʊl/", "n. [粗] 混蛋（英式）", "He's a right arsehole.", "他真是个混蛋。", ["asshole", "bastard"], []),
    ("bitch", "/bɪtʃ/", "n./v. [粗] 母狗； bitch 女人；抱怨", "Stop bitching about the job.", "别老抱怨这份工作了。", ["bastard", "slut"], []),
    ("damn", "/dæm/", "int./adj. [粗] 该死； damned 的", "Damn, that's expensive.", "妈的，真贵。", ["goddamn", "dammit"], []),
    ("goddamn", "/ɡəˈdæm/", "adj./int. [粗] 该死的；他妈的", "This goddamn phone is dead.", "这破手机没电了。", ["damn"], []),
    ("dammit", "/dəˈmɪt/", "int. [粗] 该死；妈的", "Dammit, I lost my keys again.", "妈的，钥匙又丢了。", ["damn"], []),
    ("crap", "/kræp/", "n. [粗] 垃圾；废话", "That movie was total crap.", "那部电影烂透了。", ["shit", "bullshit"], []),
    ("piss", "/pɪs/", "v./n. [粗] 尿；使恼火", "I need to piss.", "我要去尿尿。", ["pissed"], []),
    ("pissed", "/pɪst/", "adj. [粗] 生气的；喝醉的", "He's pissed at me.", "他在生我的气。", ["piss", "drunk"], []),
    ("hell", "/hel/", "int./n. [口] 地狱；见鬼；到底", "What the hell are you doing?", "你到底在干嘛？", ["damn"], []),
    ("dick", "/dɪk/", "n. [粗] 鸡巴；混蛋", "Don't be a dick.", "别这么混蛋。", ["asshole", "jerk"], []),
    ("prick", "/prɪk/", "n. [粗] 混蛋；刺；鸡巴", "Some prick cut me off in traffic.", "有个混蛋开车别了我。", ["jerk", "asshole"], []),
    ("dumbass", "/ˈdʌmbæs/", "n. [粗] 蠢货；笨蛋", "Move it, dumbass!", "快点，蠢货！", ["idiot", "moron"], []),
    ("jackass", "/ˈdʒækæs/", "n. [粗] 蠢驴；傻瓜；混蛋", "What a jackass move.", "真是个蠢透了的举动。", ["donkey", "idiot", "asshole"], []),
    ("motherfucker", "/ˈmʌðərfʌkər/", "n. [粗] 混蛋；（语气加强）家伙", "That guy's a real motherfucker.", "那家伙真是个狠角色。", ["fuck", "bastard"], []),
    ("jerk", "/dʒɜːrk/", "n. [口] 混蛋；蠢货", "Thanks, jerk.", "谢了啊，混蛋。", ["asshole", "prick"], []),
    ("scumbag", "/ˈskʌmbæɡ/", "n. [粗] 人渣；败类", "That scumbag stole my wallet.", "那个人渣偷了我的钱包。", ["bastard", "scum"], []),
    ("douchebag", "/ˈduːʃbæɡ/", "n. [粗] 混蛋；自以为是的人", "Some douchebag parked on my lawn.", "有个混蛋把车停我草坪上了。", ["jerk", "asshole"], []),
    ("idiot", "/ˈɪdiət/", "n. 白痴；笨蛋", "I feel like such an idiot.", "我感觉自己真是个白痴。", ["moron", "fool"], []),
    ("moron", "/ˈmɔːrɑːn/", "n. 低能；蠢货", "Only a moron would believe that.", "只有蠢货才会信。", ["idiot", "fool"], []),
    ("loser", "/ˈluːzər/", "n. 失败者；loser", "Don't be a loser, come on.", "别这么怂，来嘛。", ["idiot", "wimp"], []),
    ("freak", "/friːk/", "n. 怪人；狂热者", "That horror movie gave me a freak-out.", "那恐怖片吓死我了。", ["weirdo", "nerd"], []),
    ("weirdo", "/ˈwɪrdoʊ/", "n. 怪人；怪胎", "Some weirdo stared at me.", "有个怪人一直盯着我看。", ["freak", "creep"], []),
    ("creep", "/kriːp/", "n./v. 变态；毛骨悚然", "That guy's a total creep.", "那家伙是个彻头彻尾的变态。", ["weirdo", "freak"], []),
    ("whore", "/hɔːr/", "n. [粗] 妓女；荡妇", "Don't trust that whore.", "别信那个贱货。", ["slut", "bitch"], []),
    ("slut", "/slʌt/", "n. [粗] 荡妇；放荡的女人", "She called me a slut.", "她骂我荡妇。", ["whore", "bitch"], []),
    ("screw", "/skruː/", "v. [口]  screw  screw；坑；搞砸", "You screwed up big time.", "你这次搞砸大了。", ["screwed", "screwup"], []),
    ("screwed", "/skruːd/", "adj. [口] 完蛋的；被坑的", "I'm so screwed now.", "我这次完蛋了。", ["screw"], []),
    ("suck", "/sʌk/", "v. [口] 差劲；烂", "This game sucks.", "这游戏烂透了。", ["sucks"], []),
    ("bloody", "/ˈblʌdi/", "adj./adv. [英,粗] 该死的；非常", "It's bloody freezing out.", "外面冷得要死。", ["damn"], []),
    ("arse", "/ɑːrs/", "n. [英,粗] 屁股；蠢货", "Get your arse in gear.", "快点，别磨蹭。", ["ass", "butt"], []),
    ("bollocks", "/ˈbɒləks/", "int./n. [英,粗] 胡说；扯淡", "Bollocks! That's not true.", "扯淡！那不是真的。", ["bullshit"], []),
    ("ass", "/æs/", "n. [口] 屁股；驴；傻瓜", "Get your ass over here.", "把屁股挪过来。", ["arse", "butt"], []),
    ("badass", "/ˈbædæs/", "adj./n. [口] 牛逼的；厉害的人", "She's a badass driver.", "她车技超牛逼。", ["badass"], []),
    ("wanker", "/ˈwæŋkər/", "n. [英,粗] 手淫者；混蛋", "Cheeky wanker!", "不要脸的混蛋！", ["jerk", "bastard"], []),
    ("twat", "/twɑːt/", "n. [英,粗] 蠢货；混蛋", "Don't listen to that twat.", "别听那蠢货的。", ["idiot", "jerk"], []),
    ("bugger", "/ˈbʌɡər/", "n./int. [英,粗] 家伙；该死", "Bugger! I missed the bus.", "该死！错过公交了。", ["damn", "bloody"], []),
    ("punk", "/pʌŋk/", "n. [口] 小混混；菜鸟；废物", "He was such a punk in high school.", "他高中时就是个怂包。", ["loser", "wimp"], []),
    ("wimp", "/wɪmp/", "n. 懦夫；软蛋", "Don't be a wimp.", "别这么怂。", ["loser", "punk"], []),
    ("psycho", "/ˈsaɪkoʊ/", "adj./n. [口] 疯的；精神病；变态", "That driver's a psycho.", "那个司机是个疯子。", ["crazy", "nuts"], []),
    ("batshit", "/ˈbætʃɪt/", "adj. [粗] 疯癫的；抓狂的", "This traffic is batshit.", "这交通乱死了。", ["crazy", "nuts"], []),
    ("nuts", "/nʌts/", "adj. [口] 疯的；抓狂", "You'll go nuts if you wait.", "再等下去你会疯的。", ["crazy", "psycho"], []),
    ("crazy", "/ˈkreɪzi/", "adj. 疯狂的； crazed", "Are you crazy?", "你疯了吗？", ["nuts", "psycho"], []),
    ("shithead", "/ˈʃɪthed/", "n. [粗] 蠢货；混蛋", "Listen up, shitheads.", "都给我听好了，混蛋们。", ["shit", "idiot"], []),
    ("horseshit", "/ˈhɔːrʃɪt/", "int. [粗] 狗屁；胡说", "Horseshit, I don't believe you.", "狗屁，我才不信。", ["bullshit"], []),
    ("fuckhead", "/ˈfʌkhed/", "n. [粗] 蠢货；混蛋", "You big fuckhead!", "你个大蠢货！", ["fuck", "idiot"], []),
    ("bull", "/bʊl/", "n. 公牛；（英）胡扯", "Stop feeding me bull.", "别跟我扯淡了。", ["bullshit"], []),
    ("fuckup", "ˈfʌkʌp", "n. [粗] 搞砸；烂摊子", "Tonight's a total fuckup.", "今晚彻底搞砸了。", ["fuck", "screwup"], []),
    ("screwup", "ˈskruːʌp", "n. [口] 失误；搞砸", "That was a huge screwup.", "那是个大失误。", ["screw", "fuckup"], []),
    ("shitshow", "ˈʃɪtʃoʊ", "n. [粗] 闹剧；烂摊子", "This meeting is a shitshow.", "这会议就是个闹剧。", ["shit"], []),
    ("wuss", "wʊs", "n. [口] 怂包；软蛋", "Don't be such a wuss.", "别这么怂包。", ["wimp", "punk"], []),
    ("chump", "tʃʌmp", "n. [口] 冤大头；笨蛋", "Some chump paid full price.", "有个冤大头付了全价。", ["sucker", "idiot"], []),
    ("sucker", "ˈsʌkər", "n. [口] 上当的人；冤大头", "I was a total sucker.", "我完全是个冤大头。", ["chump"], []),
    ("bozo", "ˈboʊzoʊ", "n. [口] 蠢货；小丑", "That bozo forgot his lines.", "那蠢货忘词了。", ["idiot", "clown"], []),
    # ============ 二、高频口语缩略与称呼 ============
    ("gonna", "/ˈɡənə/", "aux. [口] gonna = going to 将要", "I'm gonna grab some food.", "我去拿点吃的。", ["going"], []),
    ("wanna", "/ˈwɑːnə/", "aux. [口] wanna = want to 想要", "Wanna hang out tonight?", "今晚一起出去玩吗？", ["want"], []),
    ("gotta", "/ˈɡɑːtə/", "aux. [口] gotta = got to 必须", "I gotta run, see ya.", "我得走了，回见。", ["have"], []),
    ("kinda", "/ˈkaɪndə/", "adv. [口] kinda = kind of 有点", "It's kinda cold in here.", "这里有点冷。", ["sorta"], []),
    ("sorta", "/ˈsɔːrtə/", "adv. [口] sorta = sort of 有点", "I sorta kinda forgot.", "我有那么点忘了。", ["kinda"], []),
    ("dunno", "/dəˈnoʊ/", "v. [口] dunno = don't know 不知道", "Dunno, ask her.", "不知道，问她。", ["know"], []),
    ("ain't", "/eɪnt/", "v. [口] ain't 不是/没有（非标准）", "I ain't got any money.", "我没钱。", ["isn't", "aren't"], []),
    ("yep", "/jep/", "adv. [口] 是的（= yes）", "Yep, that's me.", "对，就是我。", ["yes"], ["nope"]),
    ("nope", "/noʊp/", "adv. [口] 不（= no）", "Nope, not today.", "不，今天不行。", ["yes"], ["yep"]),
    ("nah", "/nɑː/", "int. [口] 不了；拉倒", "Nah, I'm good.", "不了，我挺好。", ["nope"], ["yeah"]),
    ("meh", "/me/", "int. [口] 一般般；无所谓", "How's the movie?" "Meh.", "电影怎么样？" "马马虎虎。", [], []),
    ("dude", "/duːd/", "n. [口] 老兄；哥们", "Hey dude, what's up?", "嘿哥们，咋样？", ["bro", "man"], []),
    ("bro", "/broʊ/", "n. [口] 兄弟；哥们", "Thanks, bro.", "谢了兄弟。", ["dude", "buddy"], []),
    ("mate", "/meɪt/", "n. [英,口] 伙计；朋友", "Cheers, mate!", "谢啦伙计！", ["buddy", "bro"], []),
    ("buddy", "/ˈbʌdi/", "n. [口] 伙伴；老兄", "Hey buddy, watch it.", "嘿老兄，注意点。", ["mate", "bro"], []),
    ("folks", "/foʊks/", "n. [口]  folks 人们；爸妈", "Hi folks, thanks for coming.", "大家好，谢谢光临。", ["family", "parents"], []),
    ("chick", "/tʃɪk/", "n. [口] 小姑娘；母鸟", "That chick over there is cute.", "那边那姑娘挺可爱。", ["girl", "broad"], []),
    ("ya", "/jɑː/", "pron. [口] ya = you 你", "Ya okay?", "你还好吧？", ["you"], []),
    ("huh", "/hʌ/", "int. [口] 嗯？（疑问）", "Huh? What did you say?", "嗯？你说啥？", [], []),
    ("oops", "/ʊps/", "int. [口] 哎呀；oops", "Oops, my bad.", "哎呀，我的错。", [], []),
    ("uh-oh", "/ʌˈoʊ/", "int. [口] Uh-oh 糟糕了", "Uh-oh, we're late.", "糟糕，我们迟到了。", [], []),
    ("c'mon", "/kəˈmɑːn/", "int. [口] 拜托；来吧", "C'mon, don't be like that.", "拜托，别这样嘛。", ["come"], []),
    ("gimme", "/ˈɡɪmi/", "v. [口] gimme = give me 给我", "Gimme a break.", "放过我吧。", ["give"], []),
    ("lemme", "/ˈlɛmi/", "v. [口] lemme = let me 让我", "Lemme see that.", "让我看看。", ["let"], []),
    ("innit", "/ˈɪnɪt/", "int. [英,口] isn't it 对吧（伦敦腔）", "Cold out there, innit?", "外面真冷，是吧？", [], []),
    ("totes", "/ˈtoʊts/", "adv. [口] totally 完全（卖萌）", "I totes agree.", "我完全同意。", ["totally"], []),
    ("irl", "/ˌaɪ ˌɑːr ˈel/", "adv. [网] 现实中的 (in real life)", "We should meet irl.", "我们该线下见一面。", [], []),
    ("tbh", "/ˌtiː biː ˈeɪtʃ/", "adv. [网] 说实话 (to be honest)", "Tbh, I don't care.", "说实话，我不在乎。", [], []),
    ("lol", "/lɒl/", "int. [网] 哈哈哈 (laugh out loud)", "Lol, that's funny.", "哈哈哈，太好笑了。", ["lmao"], []),
    ("lmao", "/ˌel ˈem eɪ ˈoʊ/", "int. [网] 笑死 (laughing my ass off)", "Lmao, no way.", "笑死，不可能。", ["lol"], []),
    ("brb", "/ˌbi ˌɑːr ˈbiː/", "int. [网] 马上回来 (be right back)", "Brb, gotta pee.", "马上回来，去个厕所。", [], []),
    ("omg", "/ˌoʊ em ˈdʒiː/", "int. [网] 我的天 (oh my god)", "Omg, really?", "我的天，真的假的？", [], []),
    ("amigo", "/əˈmiːɡoʊ/", "n. [口]  amigo 朋友", "Thanks, amigo.", "谢了朋友。", ["amigo", "buddy"], []),
    ("guys", "/ɡaɪz/", "n. [口]  guys 大家；伙计们", "Hey guys, listen up.", "嘿大家，听我说。", ["dude", "folks"], []),
    # ============ 三、高频美剧/游戏/网络生活俚语 ============
    ("chill", "/tʃɪl/", "adj./v. [口] 冷静；放松；随和", "Just chill, it's fine.", "放轻松，没事的。", ["relax"], []),
    ("vibe", "/vaɪb/", "n. [口] 氛围；感觉", "I love the vibe here.", "我喜欢这里的氛围。", [], []),
    ("cringe", "/krɪndʒ/", "v. [俚] 尴尬到脚趾抠地", "That joke was so cringe.", "那笑话尴尬死了。", ["cringey"], []),
    ("legit", "/ləˈdʒɪt/", "adj./adv. [口] 真的；靠谱的", "Is that legit?", "那是真的吗？", ["real"], ["fake"]),
    ("sketchy", "/ˈsketʃi/", "adj. [俚] 可疑的；不靠谱", "This alley looks sketchy.", "这条巷子看着很可疑。", ["shady"], []),
    ("shady", "/ˈʃeɪdi/", "adj. [俚] 有鬼的；见不得光", "Something's shady here.", "这里有点猫腻。", ["sketchy"], []),
    ("savage", "/ˈsævɪdʒ/", "adj./n. [俚] 狠的；毒舌的人", "She's savage on social media.", "她在网上说话超毒。", [], []),
    ("flex", "/fleks/", "v. [俚] 炫耀；秀", "He's always flexing his new car.", "他总炫耀他的新车。", [], []),
    ("ghost", "/ɡoʊst/", "v. [俚] 玩消失；晾着你", "He ghosted me after one date.", "见了一面他就玩消失了。", [], []),
    ("lit", "/lɪt/", "adj. [俚] 嗨翻的；超赞", "This party is lit!", "这派对嗨翻了！", [], []),
    ("dope", "/doʊp/", "adj. [俚] 酷的；超赞", "That jacket is dope.", "那夹克超酷。", ["cool"], []),
    ("sick", "/sɪk/", "adj. [俚] 酷毙的；厉害的", "That trick was sick!", "那动作酷毙了！", ["dope"], []),
    ("wasted", "/ˈweɪstɪd/", "adj. [俚] 喝趴了的", "I got totally wasted last night.", "昨晚我彻底喝趴了。", ["drunk"], []),
    ("hangover", "/ˈhæŋoʊvər/", "n. 宿醉", "Ugh, what a hangover.", "呃，宿醉难受死了。", [], []),
    ("busted", "/ˈbʌstɪd/", "adj. [口] 完蛋的；被抓的；破的", "I'm busted, mom's gonna kill me.", "完蛋了，我妈要杀了我。", [], []),
    ("bummer", "/ˈbʌmər/", "n. [口] 扫兴的事", "What a bummer, it rained.", "真扫兴，下雨了。", [], []),
    ("toxic", "/ˈtɑːksɪk/", "adj. [俚] 有毒的；让人心累的", "That relationship is toxic.", "那段关系很 toxic。", [], []),
    ("salty", "/ˈsɔːlti/", "adj. [俚] 酸心的；恼火的", "He's salty because he lost.", "他输了所以很恼火。", [], []),
    ("petty", "/ˈpɛti/", "adj. [俚] 小气的；爱记仇的", "Don't be so petty.", "别这么小气嘛。", [], []),
    ("cheesy", "/ˈtʃiːzi/", "adj. [口] 俗气的；烂俗的", "That's so cheesy.", "好烂俗啊。", ["corny"], []),
    ("corny", "/ˈkɔːrni/", "adj. [口] 老土的；冷笑话的", "Stop with the corny lines.", "别再说那些老掉牙的台词了。", ["cheesy"], []),
    ("lame", "/leɪm/", "adj. [口]  lame 无聊的；差劲", "That party was lame.", "那派对无聊死了。", ["boring"], []),
    ("noob", "/nuːb/", "n. [游戏] 菜鸟", "I'm such a noob at this game.", "我玩这游戏真是菜鸟。", ["newbie"], ["pro"]),
    ("troll", "/troʊl/", "n./v. [网] 喷子；钓鱼捣乱", "Don't feed the trolls.", "别理那些喷子。", [], []),
    ("hype", "/haɪp/", "n./v. [俚] 兴奋；炒热", "The game's hype is real.", "这游戏的热度是真的。", [], []),
    ("drama", "/ˈdrɑːmə/", "n. [口] 狗血；纠葛", "All that drama is exhausting.", "那些狗血真让人累。", [], []),
    ("rant", "/rænt/", "v./n. 咆哮；牢骚", "Let me rant for a second.", "让我吐槽两句。", [], []),
    ("vent", "/vent/", "v. [口] 倾诉；发泄", "I just need to vent.", "我就是想发泄一下。", ["rant"], []),
    ("booze", "/buːz/", "n. [口] 酒", "We bought a lot of booze.", "我们买了好多酒。", ["drunk"], []),
    ("bucks", "/bʌks/", "n. [口] 美元（复数）", "That cost like fifty bucks.", "那东西大概五十美元。", ["dollar"], []),
    ("gig", "/ɡɪɡ/", "n. [口] 演出；零工", "They got a gig downtown.", "他们在市中心有个演出。", [], []),
    ("crush", "/krʌʃ/", "n. [口] 心动对象", "I have a huge crush on her.", "我超级喜欢她。", [], []),
    ("hookup", "/ˈhʊkʌp/", "n. [俚] 艳遇；临时搭伙", "They had a hookup last night.", "他们昨晚发生了点关系。", [], []),
    ("dump", "/dʌmp/", "v. [口] 甩了；扔掉", "He dumped her via text.", "他发短信把她甩了。", [], []),
    ("flirt", "/flɜːrt/", "v. [口] 调情", "He was flirting with the barista.", "他在跟咖啡师调情。", [], []),
    ("stalk", "/stɑːk/", "v. [网] 视奸；跟踪", "I stalked her Instagram.", "我视奸了她的 ins。", [], []),
    ("geek", "/ɡiːk/", "n. [口] 极客；书呆子", "I'm such a tech geek.", "我是个科技迷。", ["nerd"], []),
    ("nerdy", "/ˈnɜːrdi/", "adj. [口] 书呆子气的", "That's so nerdy.", "好书呆子啊。", ["geek"], []),
    ("awkward", "/ˈɔːkwərd/", "adj. 尴尬的", "That was such an awkward moment.", "那真是尴尬到爆。", [], []),
    ("selfie", "/ˈselfi/", "n. [网] 自拍", "Take a selfie with me.", "跟我拍张自拍。", [], []),
    ("hashtag", "/ˈhæʃtæɡ/", "n. [网] 话题标签", "Don't forget the hashtag.", "别忘了加话题标签。", [], []),
    ("binge", "/bɪndʒ/", "v. [口] 刷剧；放纵", "I binged the whole season.", "我刷完了整季。", [], []),
    ("spoiler", "/ˈspɔɪlər/", "n. [影视] 剧透", "Spoiler alert!", "剧透预警！", [], []),
    ("simp", "/sɪmp/", "n. [俚] 舔狗", "Stop simping for her.", "别当她的舔狗了。", [], []),
    ("thirsty", "/ˈθɜːrsti/", "adj. [俚] 饥渴的；抓马的", "That caption is so thirsty.", "那文案也太饥渴了。", [], []),
    ("extra", "/ˈekstrə/", "adj. [俚] 戏多的；过头的", "She's so extra today.", "她今天戏也太多了。", [], []),
    ("shook", "/ʃʊk/", "adj. [俚] 被震到的；慌了", "I was shook when I saw it.", "看到那幕我整个人都震住了。", [], []),
    ("slay", "/sleɪ/", "v. [俚] 秒杀；美翻", "You slay in that dress.", "你穿那条裙子美翻了。", [], []),
    ("fam", "/fæm/", "n. [俚] 家人们；死党", "What's up, fam?", "家人们，咋样？", ["bro", "dude"], []),
    ("sus", "/sʌs/", "adj. [游戏] 可疑的 (suspect)", "That vote is sus.", "那一票很可疑。", ["sketchy"], []),
    ("bet", "/bet/", "int. [俚] 必须的；行啊", "Bet, see you at eight.", "行啊，八点见。", [], []),
    ("mood", "/muːd/", "n. [俚] 真实写照；状态", "Same mood.", "同一状态（真实）。", [], []),
    ("triggered", "/ˈtrɪɡərd/", "adj. [俚] 被踩雷的；炸毛的", "He got so triggered.", "他被踩雷炸毛了。", [], []),
    ("rage", "/reɪdʒ/", "n./v. 暴怒；狂怒", "I'm in full rage mode.", "我彻底进入暴怒模式。", [], []),
    ("lag", "/læɡ/", "n./v. [游戏] 卡顿；延迟", "My internet is lagging.", "我网卡死了。", [], []),
    ("respawn", "/ˌriːˈspɔːn/", "v. [游戏] 重生", "You respawn at the checkpoint.", "你在检查点重生。", [], []),
    ("hustle", "/ˈhʌsəl/", "v./n. [口] 拼；搞钱", "She's got a real hustle.", "她真的很会搞钱。", [], []),
    ("grind", "/ɡraɪnd/", "v./n. [俚] 肝；苦干", "I'm grinding to finish this.", "我在肝这个。", ["hustle"], []),
    ("sidekick", "/ˈsaɪdkɪk/", "n. [口] 副手；小跟班", "He's my sidekick in everything.", "啥事他都是我的小跟班。", [], []),
    ("hangout", "/ˈhæŋaʊt/", "n. [口] 常去的地方；闲逛", "This is my favorite hangout.", "这是我最爱的据点。", [], []),
    ("score", "/skɔːr/", "v. [口] 搞定；搞到", "I scored two free tickets.", "我搞到两张免费票。", [], []),
    ("bae", "/beɪ/", "n. [俚] 宝贝（对象）", "Me and my bae.", "我和我家宝贝。", [], []),
    ("drip", "drɪp", "n. [俚] 穿搭；行头", "Your drip is insane.", "你这身行头绝了。", [], []),
    ("banger", "ˈbæŋər", "n. [俚] 神曲；超赞的东西", "That track's a banger.", "那首歌是神曲。", [], []),
    ("mid", "mɪd", "adj. [俚] 平庸的；拉胯", "That sequel was mid.", "那续集真的一般。", [], ["fire"]),
    ("rizz", "rɪz", "n. [俚] 撩人的本事", "He's got serious rizz.", "他超会撩。", [], []),
    ("delulu", "dəˈluːluː", "adj. [俚] 恋爱脑的；不切实际", "She's so delulu about him.", "她对他是真的恋爱脑。", [], []),
    ("ick", "ɪk", "n. [俚] 下头点", "He started chewing loudly — major ick.", "他吧唧嘴，瞬间下头。", [], []),
    ("gaslight", "ˈɡæslaɪt", "v. [俚] 精神操控；PUA", "He's gaslighting her again.", "他又在精神操控她了。", [], []),
    ("cap", "kæp", "n. [俚] 谎话（no cap=不骗你）", "That story is cap.", "那故事是编的。", [], []),
    ("slaps", "slæps", "v. [俚] 超赞（音乐/食物）", "This album slaps.", "这专辑超赞。", [], []),
]

# ------------------------------------------------- 变形映射 (仅追加不在主词书的)
LEMMA_ADD = {
    "fucked": "fuck", "fuckin": "fuck", "fucks": "fuck",
    "shits": "shit", "shitting": "shit", "shitted": "shit",
    "bullshits": "bullshit", "bullshitted": "bullshit",
    "bastards": "bastard", "assholes": "asshole", "arseholes": "arsehole",
    "bitches": "bitch", "bitched": "bitch", "bitching": "bitch",
    "damns": "damn", "damned": "damn",
    "craps": "crap", "crapped": "crap", "crapping": "crap",
    "pisses": "piss", "pissing": "piss",
    "dicks": "dick", "pricks": "prick",
    "dumbasses": "dumbass", "jackasses": "jackass",
    "jerks": "jerk", "scumbags": "scumbag", "douchebags": "douchebag",
    "idiots": "idiot", "morons": "moron", "losers": "loser",
    "freaks": "freak", "weirdos": "weirdo", "whores": "whore", "sluts": "slut",
    "sucks": "suck", "sucked": "suck", "sucking": "suck",
    "screwed": "screw", "screws": "screw",
    "wankers": "wanker", "twats": "twat", "buggers": "bugger",
    "punks": "punk", "wimps": "wimp", "psychos": "psycho",
    "chills": "chill", "chilled": "chill", "chilling": "chill",
    "vibes": "vibe", "vibing": "vibe",
    "cringed": "cringe", "cringes": "cringe",
    "flexed": "flex", "flexing": "flex",
    "ghosted": "ghost", "ghosting": "ghost",
    "hyped": "hype", "hypes": "hype",
    "ranted": "rant", "rants": "rant",
    "vented": "vent", "vents": "vent",
    "flirted": "flirt", "flirts": "flirt",
    "stalked": "stalk", "stalks": "stalk",
    "dumped": "dump", "dumps": "dump",
    "gigs": "gig", "crushes": "crush",
    "noobs": "noob", "trolls": "troll",
    "binged": "binge", "binges": "binge",
    "simps": "simp", "slayed": "slay", "slays": "slay",
    "lamed": "lame",
}


def load_existing_words():
    words = set()
    for fn in sorted(os.listdir(BOOKS_DIR)):
        if not fn.endswith(".js") or fn == "slang.js":
            continue
        with io.open(os.path.join(BOOKS_DIR, fn), "r", encoding="utf-8") as f:
            for m in re.finditer(r'"word"\s*:\s*"([^"]+)"', f.read()):
                words.add(m.group(1).strip().lower())
    return words


def load_ecdict_phonetics():
    ph = {}
    if not os.path.exists(ECDICT):
        return ph
    with io.open(ECDICT, "r", encoding="utf-8", errors="replace", newline="") as f:
        for row in csv.reader(f):
            if len(row) >= 2 and row[0]:
                w = row[0].strip().lower()
                if w and row[1].strip() and w not in ph:
                    ph[w] = row[1].strip()
    return ph


def main():
    existing = load_existing_words()
    ecdict_ph = load_ecdict_phonetics()

    entries = []
    skipped = []
    seen = set()
    for word, phon, meaning, sent, sentcn, rel, ant in RAW:
        w = word.strip().lower()
        if w in existing or w in seen:
            skipped.append(word)
            continue
        seen.add(w)
        if w in ecdict_ph:
            phon = ecdict_ph[w]
        if not phon.startswith("/"):
            phon = "/" + phon + "/"
        entries.append({
            "word": word, "phonetic": phon, "meaning": meaning,
            "sentence": sent, "sentenceCn": sentcn,
            "related": rel, "antonyms": ant,
        })

    # ---- 写 slang.js ----
    body = json.dumps(entries, ensure_ascii=False, indent=2)
    js = (
        "/* 由 tools/build_slang_book.py 自动生成: 真实口语/俚语/粗口词书 */\n"
        "App.words.registerBook({\n"
        '  id: "slang",\n'
        '  name: "俚语与粗口",\n'
        '  category: "进阶",\n'
        '  desc: "真实口语、美剧与日常交流中的高频俚语、缩略与粗口 (考试词表外)",\n'
        "  words: " + body + ",\n"
        "});\n"
    )
    out = os.path.join(BOOKS_DIR, "slang.js")
    with io.open(out, "w", encoding="utf-8", newline="\n") as f:
        f.write(js)

    # ---- 追加 lemma-map ----
    lemma_added = []
    if os.path.exists(LEMMMA):
        with io.open(LEMMMA, "r", encoding="utf-8") as f:
            text = f.read()
        have = set(m.group(1).lower() for m in re.finditer(r'"([^"]+)"\s*:', text))
        new_lines = []
        for k, v in sorted(LEMMA_ADD.items()):
            if k.lower() in have or k.lower() in existing:
                continue
            new_lines.append('  "%s": "%s",' % (k, v))
        if new_lines:
            idx = text.rstrip().rfind("};")
            text = text[:idx] + "\n".join(new_lines) + "\n" + text[idx:]
            with io.open(LEMMMA, "w", encoding="utf-8", newline="\n") as f:
                f.write(text)
            lemma_added = [k for k in sorted(LEMMA_ADD) if ('"%s"' % k) in text]

    # ---- 更新 index.html ----
    with io.open(INDEX, "r", encoding="utf-8") as f:
        html = f.read()
    if "js/books/slang.js" not in html:
        html = html.replace(
            '<script src="js/books/reading.js?v=2"></script>',
            '<script src="js/books/reading.js?v=2"></script>\n'
            '  <script src="js/books/slang.js?v=1"></script>')
    if lemma_added:
        html = html.replace('js/lemma-map.js?v=1', 'js/lemma-map.js?v=2')
    with io.open(INDEX, "w", encoding="utf-8", newline="\n") as f:
        f.write(html)

    # ---- 终端报告 ----
    print("slang.js 最终收录词数: %d" % len(entries))
    print("跳过重复词 (%d): %s" % (len(skipped), ", ".join(skipped) if skipped else "(无)"))
    print("lemma-map 追加变形: %d 条" % len(lemma_added))
    print("\n--- 抽样 ---")
    for target in ("fuck", "bastard", "bullshit", "cringe", "gonna"):
        for e in entries:
            if e["word"].lower() == target:
                print(json.dumps(e, ensure_ascii=False, indent=2))
                break
        else:
            print("%s: (被跳过/未收录)" % target)


if __name__ == "__main__":
    main()