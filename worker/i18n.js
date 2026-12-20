      const langStorageKey = 'x-domino-lang';
      let siteLang = (() => {
        try {
          return localStorage.getItem(langStorageKey) === 'en' ? 'en' : 'ar';
        } catch {
          return 'ar';
        }
      })();

      const charTranslations = {
        moallem: { ar: 'المعلم حنفي', en: 'El-Moallem' },
        osta: { ar: 'الأسطى سيد', en: 'El-Osta' },
        afandi: { ar: 'الأفندي', en: 'El-Afandi' },
        am_said: { ar: 'عم سعيد', en: 'Uncle Said' },
        nawal: { ar: 'مدام نوال', en: 'Mme Nawal' },
        mansour: { ar: 'القبطان', en: 'The Captain' },
        gaber: { ar: 'الصعيدي', en: 'El-Saidi' },
        fouad: { ar: 'الحاج فؤاد', en: 'Hajj Fouad' },
        pasha: { ar: 'الباشا', en: 'El-Pasha' },
        moallema: { ar: 'المعلمة توحة', en: 'El-Moallema' },
        khawaga: { ar: 'الخواجة', en: 'El-Khawaga' },
        king: { ar: 'ملك الترابيزة', en: 'Table King' }
      };

      const reactionTranslations = {
        meme: {
          swallow: { ar: 'ابلع', en: 'Take that!' },
          surprise: { ar: 'يا نهار أبيض!', en: 'Oh my!' },
          closed: { ar: 'قفلتها!', en: 'Locked it!' },
          bravo: { ar: 'عفارم عليك', en: 'Well played!' },
          okay: { ar: 'ماشي يا عم', en: 'Alright buddy' },
          asleep: { ar: 'نمت ولا إيه؟', en: 'Fell asleep?' },
          love: { ar: 'حبيبي', en: 'Much love' },
          wait: { ar: 'استنى بس!', en: 'Hold on!' }
        },
        clip: {
          gift: { ar: 'خد كارت!', en: 'Take a tile!' },
          score: { ar: 'البونط زاد!', en: 'Points rising!' },
          react: { ar: 'ردّ الفعل', en: 'Reaction!' },
          look: { ar: 'النظرة', en: 'The Look' },
          laugh: { ar: 'الضحكة', en: 'The Laugh' }
        }
      };

      const cafeItemTranslations = {
        cafe: { ar: 'القهوة المصرية الكلاسيكية', en: 'Classic Egyptian Cafe' },
        navy: { ar: 'الكحلي المودرن', en: 'Modern Royal Navy' },
        khan: { ar: 'خان الخليلي · عنابي وذهبي', en: 'Khan El-Khalili · Burgundy Gold' },
        vip: { ar: 'صالون VIP · أسود وذهبي', en: 'VIP Lounge · Black Gold' },
        ivory: { ar: 'العاج الكلاسيكي', en: 'Classic Ivory' },
        noir: { ar: 'أبيض وأسود لامع', en: 'Glossy Noir' },
        emerald: { ar: 'الزمردي الملكي', en: 'Royal Emerald' },
        gold: { ar: 'الذهبي الملكي', en: 'Royal Gold' },
        crystal: { ar: 'الألماسي المضيء', en: 'Luminous Crystal' },
        throw_shibshib: { ar: 'شبشب القهوة', en: 'Cafe Slipper' },
        throw_coffee: { ar: 'قهوة مظبوط', en: 'Egyptian Coffee' },
        throw_bomb: { ar: 'قنبلة إكس', en: 'X Bomb' },
        victory_classic: { ar: 'الاحتفال العادي', en: 'Classic Finish' },
        victory_confetti: { ar: 'كونفيتي القهوة', en: 'Cafe Confetti' },
        victory_coins: { ar: 'مطر الكوينز الذهبي', en: 'Golden Coin Rain' },
        victory_fireworks: { ar: 'ألعاب نارية ملكية', en: 'Royal Fireworks' }
      };

      const i18nStrings = {
        copyRoomLink: {"ar": "اضغط لنسخ كود الغرفة ورابط الدعوة", "en": "Copy room code and invite link"},
        timeRemaining: {"ar": "الوقت المتبقي", "en": "Time remaining"},
        zoomOutTiles: {"ar": "تصغير الكروت", "en": "Make tiles smaller"},
        zoomInTiles: {"ar": "تكبير الكروت", "en": "Make tiles larger"},
        tableChat: {"ar": "دردشة القعدة", "en": "Table chat"},
        reactionMenu: {"ar": "ميمز وكليبات", "en": "Memes and clips"},
        audioMenu: {"ar": "الصوت", "en": "Audio"},
        fullscreen: {"ar": "ملء الشاشة", "en": "Fullscreen"},
        tableJoinRequests: {"ar": "طلبات دخول القعدة", "en": "Table join requests"},
        scrollTilesLeft: {"ar": "تمرير الكروت شمال", "en": "Scroll tiles left"},
        scrollTilesRight: {"ar": "تمرير الكروت يمين", "en": "Scroll tiles right"},
        friendsAndAccount: {"ar": "الأصدقاء والحساب", "en": "Friends and account"},
        accountMenu: {"ar": "حساب اللاعب", "en": "Player account"},
        tableAppearance: {"ar": "ألوان القعدة", "en": "Table appearance"},
        watchLink: {"ar": "رابط المشاهدة", "en": "Spectator link"},
        roomCode: {"ar": "كود الغرفة", "en": "Room code"},
        closeChat: {"ar": "إغلاق الدردشة", "en": "Close chat"},
        reactionType: {"ar": "نوع التفاعل", "en": "Reaction type"},
        trainingExercises: {"ar": "تمارين التدريب", "en": "Practice exercises"},
        gameLink: {"ar": "رابط اللعبة", "en": "Game link"},

        roomBadge: {"ar": "🌐 غرفة:", "en": "🌐 Room:"},
        readyToStart: {"ar": "جاهز للبدء", "en": "Ready to start"},
        initialTimer: {"ar": "20ث", "en": "20s"},
        gameName: {"ar": "إكس دومينو", "en": "X DOMINO"},
        closeDialog: {"ar": "إغلاق", "en": "Close"},
        chooseSeat: {"ar": "يا بالع، اختار كرسيك", "en": "Balaa, choose your seat"},
        performance: {"ar": "قياس الأداء", "en": "Performance"},
        measurements: {"ar": "القراءات بتتسجل في الصفحة دي بس، وبتبدأ من جديد مع تحديثها.", "en": "Measurements are kept on this page and reset when you reload."},
        onlineStatus: {"ar": "أونلاين", "en": "Online"},
        privateRoom: {"ar": "غرفة أصحاب", "en": "Private room"},
        roomCodeLabel: {"ar": "غرفة رقم", "en": "Room code"},
        roomCodePrefix: {"ar": "غرفة رقم:", "en": "Room code:"},
        playerAccount: {"ar": "حساب اللاعب", "en": "Player account"},
        recordMatches: {"ar": "سجّل دخولك عشان كل عشرة كاملة تتحسب لك.", "en": "Sign in to record completed matches."},
        signIn: {"ar": "تسجيل دخول", "en": "Sign in"},
        tablePlayers: {"ar": "اللاعبون على الترابيزة (", "en": "Players at the table ("},
        initialPlayers: {"ar": "4 لاعبين • الحد 101", "en": "4 players · Limit 101"},
        quickChatPlay: {"ar": "العب يا معلم!", "en": "Your move!"},
        quickChatX: {"ar": "إكس ولا إيه؟", "en": "Going for X?"},
        quickChatBlocked: {"ar": "يا ساتر قفلت!", "en": "The table is blocked!"},
        quickChatPraise: {"ar": "تسلم إيدك 👏", "en": "Nice play 👏"},
        roundOver: {"ar": "نهاية الجولة", "en": "Round over"},
        roundDetails: {"ar": "تفاصيل الجولة وكشف الأيدي", "en": "Round details and revealed hands"},
        balaaLabel: {"ar": "🚰 البلاعة:", "en": "🚰 Balaa:"},
        balaaExplanation: {"ar": "وصل للحد الأعلى وانفرد بالخسارة النهائية للمباراة!", "en": "Reached the limit with the sole highest score!"},
        swapPrompt: {"ar": "بدّل مكانك مع لاعب واحد في العشرة الجاية", "en": "Swap seats with one player for the next match"},
        swapSeat: {"ar": "بدّل مكاني", "en": "Swap my seat"},
        newEmail: {"ar": "الإيميل الجديد", "en": "New email"},
        password: {"ar": "كلمة المرور", "en": "Password"},
        confirmPassword: {"ar": "أكّد كلمة المرور", "en": "Confirm password"},
        playerLabel: {"ar": "اللاعب", "en": "Player"},

        installBtn: { ar: 'تحميل التطبيق', en: 'Get App' },
        installAria: { ar: 'تحميل وتثبيت تطبيق إكس دومينو', en: 'Download and install X Domino app' },
        shopBadgeTitle: { ar: 'فتح المتجر والمحفظة', en: 'Open Shop & Wallet' },
        roomsBadgeLabel: { ar: 'غرف نشطة', en: 'Live Rooms' },
        navPlay: { ar: 'الرئيسية', en: 'Lobby' },
        navRooms: { ar: 'الغرف', en: 'Rooms' },
        navLeaderboard: { ar: 'المتصدرين', en: 'Leaders' },
        navChallenges: { ar: 'التحديات', en: 'Quests' },
        navProfile: { ar: 'ملفي', en: 'Profile' },
        navShop: { ar: 'المتجر', en: 'Shop' },
        dockRooms: { ar: 'الغرف', en: 'Rooms' },
        dockLeaders: { ar: 'المتصدرين', en: 'Rankings' },
        dockQuests: { ar: 'التحديات', en: 'Quests' },
        dockStats: { ar: 'إحصائياتي', en: 'My Stats' },
        clubKicker: { ar: 'قعدة القهوة المصرية الأصيلة', en: 'Authentic 4-Player Domino Club' },
        clubTitle: { ar: 'إكس دومينو', en: 'X DOMINO' },
        clubDescription: { ar: 'أربع لاعبين على ترابيزة واحدة.', en: 'Four players at one table.' },
        dominoVariant_x: { ar: 'إكس دومينو', en: 'X Domino' },
        dominoVariant_classic: { ar: 'الدومينو العادية', en: 'Classic Dominoes' },
        fivesLimitHint: { ar: 'بعد نهاية الجولة، صاحب أعلى رصيد يكسب العشرة لو وصل للحد أو عدّاه.', en: 'After the round, the player with the sole highest score wins the match if they reach or pass this score.' },
        dominoVariant_fives: { ar: 'الدومينو الأمريكاني', en: 'American Dominoes · All Fives' },
        classicMode_pairs: { ar: 'زوجي · 4 لاعبين', en: 'Pairs · 4 Players' },
        classicMode_individual: { ar: 'فردي · لاعبين', en: '1v1 · 2 Players' },
        changeDominoGame: { ar: 'اختيار اللعبة', en: 'Choose game' },
        btnOnline: { ar: 'اللعب أونلاين', en: 'Play Online' },
        btnOffline: { ar: 'لعب بدون نت', en: 'Offline Play' },
        btnMyAccount: { ar: 'حسابي', en: 'Account' },
        btnQuickJoin: { ar: 'انضمام سريع', en: 'Quick Match' },
        btnPrivateRoom: { ar: 'غرفة أصحاب', en: 'Friends Room' },
        btnBack: { ar: 'رجوع', en: 'Back' },
        quickStartTitle: { ar: 'ابدأ اللعب فوراً', en: 'Quick Launch' },
        quickMatchDesc: { ar: 'ادخل أقرب طاولة عامة جاهزة', en: 'Jump into an open public table' },
        privateRoomDesc: { ar: 'أنشئ كود خاص وادعُ أصحابك', en: 'Create a private code for friends' },
        soloMatchTitle: { ar: 'ضد الكمبيوتر', en: 'Solo vs AI' },
        soloMatchDesc: { ar: 'تدريب سريع في أي وقت', en: 'Practice anytime offline or solo' },
        joinCodePlaceholder: { ar: 'كود الغرفة (8 حروف)...', en: 'Room code (8 chars)...' },
        joinCodeBtn: { ar: 'دخول كود', en: 'Join Code' },
        dailyPreviewTitle: { ar: 'تحديات اليوم', en: "Today's Challenges" },
        viewAllBtn: { ar: 'عرض الكل', en: 'View All' },
        onlineRoomsTitle: { ar: 'الغرف الأونلاين المتاحة', en: 'Live Online Rooms' },
        onlineRoomsSub: { ar: 'انضم مباشرة لأي طاولة عامة أو افتح طاولة جديدة بإعداداتك.', en: 'Join any open public table directly or host a new public room.' },
        refreshBtn: { ar: 'تحديث', en: 'Refresh' },
        createPublicBtn: { ar: '+ فتح طاولة عامة', en: '+ Create Public Table' },
        leaderboardSeason: { ar: 'فترة الترتيب', en: 'Ranking period' },
        leaderboardAllTime: { ar: 'كل الوقت', en: 'All time' },
        leaderboardWeekly: { ar: 'الأسبوع الحالي', en: 'This week' },
        leaderboardMonthly: { ar: 'الشهر الحالي', en: 'This month' },
        botDifficulty: { ar: 'مستوى الكمبيوتر', en: 'Bot difficulty' },
        botDifficultyEasy: { ar: 'سهل', en: 'Easy' },
        botDifficultyMedium: { ar: 'متوسط', en: 'Medium' },
        botDifficultyProfessional: { ar: 'محترف', en: 'Pro' },
        leaderboardTitle: { ar: 'لوحة المتصدرين', en: 'Global Leaderboard' },
        leaderboardSub: { ar: 'الترتيب حسب نقاط وفوز المباريات الأونلاين المصنّفة.', en: 'Ranked by points and wins in competitive online matches.' },
        newPasswordMinimum: { ar: 'كلمة المرور لازم تكون ٨ خانات أو أكتر.', en: 'Password must be at least 8 characters.' },
        challengesTitle: { ar: 'التحديات اليومية', en: 'Daily Challenges' },
        challengesSub: { ar: 'أكمل التحديات في المباريات اليومية واستلم عملات القهوة مجاناً.', en: 'Complete daily match goals and claim free cafe coins.' },
        profileHubTitle: { ar: 'ملفي وإحصائياتي', en: 'Player Profile & Stats' },
        presenceLabel: { ar: 'حالة الظهور للأصدقاء', en: 'Visibility to Friends' },
        editProfileBtn: { ar: 'تعديل الحساب والأفاتار', en: 'Edit Profile & Avatar' },
        footerCredit: { ar: 'تصميم اللعبة — حماد & علي', en: 'Game Design — Hammad & Ali' },
        perfBtn: { ar: 'قياس الأداء', en: 'Performance' },
        rulesBtn: { ar: 'قواعد إكس', en: 'Game Rules' },
        trainingBtn: { ar: 'جولة تدريب', en: 'Practice Trial' },
        closeBtn: { ar: 'إغلاق', en: 'Close' },
        cancelBtn: { ar: 'إلغاء', en: 'Cancel' },
        loginBtn: { ar: 'تسجيل دخول', en: 'Sign In' },
        registerBtn: { ar: 'حساب جديد', en: 'Sign Up' },
        logoutBtn: { ar: 'خروج من الحساب', en: 'Sign Out' },
        usernameLabel: { ar: 'اسم المستخدم', en: 'Username' },
        passwordLabel: { ar: 'كلمة المرور', en: 'Password' },
        passwordConfirmLabel: { ar: 'اكتب كلمة المرور تاني', en: 'Confirm Password' },
        invitesAndFriendsBtn: { ar: 'الدعوات والأصحاب', en: 'Friends & Invites' },
        shopAndCustomizeBtn: { ar: 'تخصيص ومتجر', en: 'Shop & Style' },
        profileNicknameLabel: { ar: 'اسمك في القعدة', en: 'Table nickname' },
        profileEditName: { ar: 'عدّل', en: 'Edit' },
        profileAvatarLabel: { ar: 'الأفاتار', en: 'Avatar' },
        guestNicknameLabel: { ar: 'اسمك في القعدة (Nickname) والأفاتار', en: 'Table Nickname & Avatar' },
        guestNicknamePlaceholder: { ar: 'اكتب اسمك هنا...', en: 'Enter your nickname...' },
        inviteJoinGuest: { ar: 'ادخل كضيف', en: 'Join as Guest' },
        limitSettingLabel: { ar: 'حد نهاية المباراة', en: 'Target Limit' },
        clockSettingLabel: { ar: 'وقت الدور', en: 'Turn Timer' },
        allOption: { ar: 'الكل', en: 'All' },
        sec15: { ar: '١٥ ث', en: '15s' },
        sec20: { ar: '٢٠ ث', en: '20s' },
        sec25: { ar: '٢٥ ث', en: '25s' },
        sec30: { ar: '٣٠ ث', en: '30s' },
        sec40: { ar: '٤٠ ث', en: '40s' },
        sec50: { ar: '٥٠ ث', en: '50s' },
        quickAllHint: { ar: '«الكل» بتقبل أي قيمة عند البحث عن طاولة.', en: '"All" matches any table setting when searching.' },
        startAllHint: { ar: 'عند بدء ماتش، «الكل» بتختار قيمة من الاختيارات تلقائيًا.', en: 'When starting a match, "All" picks a supported value automatically.' },
        orientationLabel: { ar: 'اتجاه اللعب', en: 'Table Orientation' },
        orientationAuto: { ar: 'تلقائي', en: 'Auto' },
        orientationPortrait: { ar: 'رأسي', en: 'Portrait' },
        tileScaleLabel: { ar: 'حجم كروت الطاولة:', en: 'Board Tile Size:' },
        tableColorLegend: { ar: 'لون الطاولة', en: 'Table Felt' },
        tileColorLegend: { ar: 'لون الكروت', en: 'Tile Finish' },
        funnyClipsToggle: { ar: 'المقاطع الفكاهية', en: 'Funny Video Clips' },
        notifyToggle: { ar: 'تنبيهات الدور والدعوات', en: 'Turn & Invite Alerts' },
        roomSettingsSummary: { ar: 'إعدادات الغرفة الأونلاين', en: 'Online Room Settings' },
        admissionLegend: { ar: 'دخول اللاعبين', en: 'Player Admission' },
        admissionOpen: { ar: 'بالرابط أو الكود', en: 'Via Link or Code' },
        admissionApproval: { ar: 'بموافقة المضيف', en: 'Host Approval' },
        chatModeLegend: { ar: 'دردشة القعدة', en: 'Table Chat' },
        chatOpen: { ar: 'كتابة حرة ورسائل سريعة', en: 'Free & Quick Chat' },
        chatQuick: { ar: 'رسائل سريعة بس', en: 'Quick Chat Only' },
        allowSpectators: { ar: 'السماح بالمشاهدة برابط منفصل', en: 'Allow Spectators via Separate Link' },
        spectatorNote: { ar: 'المتفرج بيشوف الطاولة أثناء اللعب والكروت بعد نهاية الجولة.', en: 'Spectators see the board during play and hands after each round.' },
        friendsAndRankBtn: { ar: 'أصحابي والترتيب', en: 'Friends & Rank' },
        copyWatchLink: { ar: 'نسخ رابط المشاهدة', en: 'Copy Watch Link' },
        cancelJoinWait: { ar: 'إلغاء الطلب', en: 'Cancel Request' },
        hotspotBtn: { ar: 'هوتسبوت', en: 'Local Hotspot' },
        startPlayBtn: { ar: 'ابدأ اللعب', en: 'Start Match' },
        createPrivateBtn: { ar: 'إنشاء غرفة خاصة', en: 'Create Private Room' },
        findTableBtn: { ar: 'دوّر على طاولة', en: 'Find a Table' },
        acceptAlternateBtn: { ar: 'انضم لأقرب طاولة', en: 'Join Closest Table' },
        openPublicWithSettings: { ar: 'افتح طاولة عامة بإعداداتك', en: 'Open Public Table with Your Settings' },
        leaveCurrentRoom: { ar: 'مغادرة الغرفة الحالية', en: 'Leave Current Room' },
        leaveLocalMatch: { ar: 'إنهاء الماتش والرجوع للرئيسية', en: 'End Match & Return Home' },
        joinRoomBtn: { ar: 'انضم لغرفة 🚪', en: 'Join Room 🚪' },
        lobbyLeaveBtn: { ar: 'مغادرة الغرفة ✕', en: 'Leave Room ✕' },
        lobbyInviteHint: { ar: 'ابعت الكود أو رابط الدعوة لصحابك عشان يدخلوا معاك في نفس القعدة:', en: 'Share the code or invite link with friends to join your table:' },
        inviteFriendsBtn: { ar: 'ادعُ أصحابك', en: 'Invite Friends' },
        copyLinkBtn: { ar: 'نسخ الرابط', en: 'Copy Link' },
        whatsappBtn: { ar: 'واتساب', en: 'WhatsApp' },
        readyBtn: { ar: 'جاهز', en: 'Ready' },
        hostStartBtn: { ar: 'ابدأ المباراة الآن (وإكمال أي مقعد فاضي ببوت) 🎲', en: 'Start Match Now (Fill empty seats with AI) 🎲' },
        guestWaitNote: { ar: '⏳ في انتظار صاحب الغرفة (المضيف) لبدء المباراة...', en: '⏳ Waiting for the room host to start the match...' },
        chatTitle: { ar: '💬 كلام القعدة', en: '💬 Table Chat' },
        chatCloseBtn: { ar: 'إغلاق ✕', en: 'Close ✕' },
        chatPlaceholder: { ar: 'اكتب رسالة لصحابك...', en: 'Type a message...' },
        sendBtn: { ar: 'إرسال', en: 'Send' },
        revealTabBtn: { ar: '🃏 عرض الكشف والنتيجة', en: '🃏 Reveal & Scores' },
        boardTabBtn: { ar: '👁️ عرض الطاولة', en: '👁️ View Board' },
        exitBtn: { ar: 'خروج', en: 'Exit' },
        nextBtn: { ar: 'التالي', en: 'Next' },
        reactionsTitle: { ar: 'ميمز وكليبات', en: 'Memes & Clips' },
        memesTab: { ar: 'ميمز', en: 'Memes' },
        clipsTab: { ar: 'كليبات', en: 'Clips' },
        myProfileTitle: { ar: 'حسابي', en: 'My Account' },
        saveChangesBtn: { ar: 'حفظ التعديلات', en: 'Save Changes' },
        friendsDialogTitle: { ar: 'أصحابي والترتيب', en: 'Friends & Activity' },
        friendUsernameLabel: { ar: 'اليوزر نيم بتاع صاحبك', en: "Friend's Username" },
        sendRequestBtn: { ar: 'ابعت طلب', en: 'Send Request' },
        friendsTab: { ar: 'الأصحاب', en: 'Friends' },
        requestsTab: { ar: 'الطلبات', en: 'Requests' },
        gameInvitesTab: { ar: 'دعوات اللعب', en: 'Game Invites' },
        searchFriendsLabel: { ar: 'ابحث باسم القعدة', en: 'Search by Nickname' },
        incomingRequestsTitle: { ar: 'طلبات وصلتك', en: 'Incoming Requests' },
        outgoingRequestsTitle: { ar: 'طلبات بعتها', en: 'Sent Requests' },
        rulesDialogTitle: { ar: 'قواعد إكس', en: 'X Domino Rules' },
        tryTrainingBtn: { ar: 'جرّب التدريب', en: 'Try Practice Trial' },
        trainingDialogTitle: { ar: 'جولة تدريب', en: 'Practice Trial' },
        trialGive: { ar: 'الإعطاء', en: 'Give Tile' },
        trialSub: { ar: 'البديل', en: 'Substitute' },
        trialTayr: { ar: 'طير', en: 'Tayr' },
        installDialogTitle: { ar: 'تحميل إكس دومينو', en: 'Download X Domino' },
        installNowBtn: { ar: 'ثبّت التطبيق', en: 'Install App' },
        copyGameLinkBtn: { ar: 'نسخ رابط اللعبة', en: 'Copy Game Link' },
        copyRoomLinkBtn: { ar: 'نسخ رابط الغرفة', en: 'Copy Room Link' },
        exitDialogTitle: { ar: 'تخرج من الطاولة؟', en: 'Leave the Table?' },
        continuePlayBtn: { ar: 'هتكمل', en: 'Keep Playing' },
        onlineExitBtn: { ar: 'هتبلع العشرة', en: 'Take the match loss' },
        confirmExitBtn: { ar: '✓ تأكيد الخروج', en: '✓ Confirm Exit' },
        menuBtnLabel: { ar: 'القائمة', en: 'Menu' },
        sortHandBtn: { ar: 'ترتيب اليد', en: 'Sort Hand' },
        spectatorStatus: { ar: 'وضع المشاهدة · الكروت بتظهر بعد نهاية الجولة', en: 'Spectator Mode · Hands revealed after each round' },
        endWatchBtn: { ar: 'إنهاء المشاهدة', en: 'Stop Watching' },
        momentDismissTitle: { ar: 'اضغط للإخفاء', en: 'Tap to dismiss' },
        enableMomentAudio: { ar: 'تشغيل الصوت', en: 'Enable sound' },
        clubHubLabel: { ar: 'نادي إكس دومينو', en: 'X Domino Club' },
        appUpdateAvailable: { ar: 'فيه تحديث جديد للعبة.', en: 'A game update is available.' },
        appUpdateNow: { ar: 'حدّث دلوقتي', en: 'Update now' },
        appUpdateLater: { ar: 'لاحقًا', en: 'Later' }
      };

      const rulesListHTML = {
        ar: `<li>كل مباراة جديدة فيها ٤ لاعبين، وكل لاعب يبدأ بـ٧ كروت.</li>
      <li>أول جولة يبدأ فيها صاحب الدش ٦/٦، واللعب يلف عكس عقارب الساعة. في مرحلة السد، بنقفل أذرع الدش بكارت مناسب قبل اللعب المفتوح.</li>
      <li>نزّل كارت يطابق رقم الطرف المفتوح. بعد السد، لو لاعب اتعطل، اللاعب اللي قبله ممكن يدّيه كارت أو يلعب مكانه بديلًا حسب إيده.</li>
      <li>بعد الإعطاء، الدور يعدّي من مستلم الكارت للي بعده. أي لاعب معندوش حركة صالحة بيتخطّى تلقائيًا لحد أول لاعب يقدر ينزّل كارت.</li>
      <li><strong>إكس</strong> لما تخلّص كروتك أو تسيب البلاطة وحدها بعد حركة صالحة. إكس يخصم ٢٥ من بونطك.</li>
      <li><strong>طير</strong> ممكن بعد حركة عادية لو فضل في إيدك ٥ بونط أو أقل. لو مفيش حد يقدر يلعب، الجولة بتتقفل ويتحسب بونط الكروت المتبقية.</li>
      <li>العشرة بتخلص عند حد ١٠١ أو ١٥١ لما أعلى لاعب ينفرد بالبونط ويبقى البلاعة. اللي على شمال البلاعة مباشرة هو ملك العشرة. لو أعلى بونط متعادل، تلعبوا جولة كسر تعادل.</li>
      <li>مدة الدور ١٥ أو ٢٠ أو ٢٥ ثانية حسب إعداد المباراة. بعدها الكمبيوتر يلعب بدالك، بالأولوية لإكس ثم طير ثم الاستكمال.</li>`,
        en: `<li>Every match has 4 players, and each player starts with 7 domino tiles.</li>
      <li>Round 1 opens with double 6/6, moving counter-clockwise. During the sealing phase, all 4 arms of the spinner are sealed before open play.</li>
      <li>Play a tile matching an open arm. After sealing, if a player has no legal play, the previous player may Give a playable tile or Play a Substitute.</li>
      <li>After a Give, the turn passes past the recipient. Any player without a valid action is skipped automatically.</li>
      <li><strong>X</strong> triggers when you empty your hand or leave only the 0/0 tile after a legal play, deducting 25 points from your score.</li>
      <li><strong>Tayr</strong> can be declared after a normal move if your remaining hand totals 5 pips or fewer.</li>
      <li>The match ends at 101 or 151 when one player holds the sole highest score (the Balaa). The player immediately to the Balaa’s left is match king; ties at the top play a tiebreaker round.</li>
      <li>Turn timer is 15, 20, or 25 seconds depending on room settings; on timeout AI plays automatically prioritizing X, Tayr, then legal play.</li>`
      };

      const installPlatformHTML = {
        ios: {
          ar: `<ol class="rules-list"><li>افتح رابط اللعبة في <strong>Safari</strong>.</li><li>من قائمة <strong>مشاركة</strong>، اختار <strong>إضافة إلى الشاشة الرئيسية</strong>.</li><li>لو ظهر «فتح كتطبيق ويب»، فعّله. بعدها اضغط <strong>إضافة</strong>.</li></ol>`,
          en: `<ol class="rules-list"><li>Open the game link in <strong>Safari</strong>.</li><li>Tap <strong>Share</strong>, then choose <strong>Add to Home Screen</strong>.</li><li>Enable "Open as Web App" if shown, then tap <strong>Add</strong>.</li></ol>`
        },
        android: {
          ar: `<ol class="rules-list"><li>حمّل ملف الـ <strong>APK</strong> من الزر بالأسفل أو افتح الرابط في <strong>Chrome</strong>.</li><li>من قائمة المتصفح، اختار <strong>تثبيت التطبيق</strong> أو <strong>إضافة إلى الشاشة الرئيسية</strong>.</li><li>اضغط <strong>تثبيت</strong> عشان تظهر أيقونة إكس دومينو.</li></ol>`,
          en: `<ol class="rules-list"><li>Download the <strong>APK</strong> package above, or open the game in <strong>Chrome</strong>.</li><li>Open the browser menu and tap <strong>Install App</strong> or <strong>Add to Home Screen</strong>.</li><li>Confirm <strong>Install</strong> to add X Domino to your device.</li></ol>`
        },
        desktop: {
          ar: `<p>افتح رابط اللعبة في <strong>Chrome</strong> أو <strong>Edge</strong>، واضغط أيقونة التثبيت جنب شريط العنوان، أو حمّل نسخة الأندرويد (APK) لموبايلك من الأعلى.</p>`,
          en: `<p>Open the game in <strong>Chrome</strong> or <strong>Edge</strong> and click the install icon in the address bar, or download the Android APK above for your phone.</p>`
        }
      };

      function isEn() {
        return siteLang === 'en';
      }

      function tr(arText, enText) {
        return siteLang === 'en' ? enText : arText;
      }

      function rateLimitMessage(seconds) {
        return Number.isSafeInteger(seconds) && seconds > 0
          ? tr(`استنى ${seconds} ثانية وجرّب تاني.`, `Try again in ${seconds}s.`)
          : tr('استنى شوية وجرّب تاني.', 'Wait a moment and try again.');
      }

      function t(key) {
        const entry = i18nStrings[key];
        if (!entry) return key;
        return entry[siteLang] || entry.ar;
      }

      function charName(charOrId) {
        const id = typeof charOrId === 'string' ? charOrId : charOrId?.id;
        const found = charTranslations[id];
        if (found) return found[siteLang] || found.ar;
        return typeof charOrId === 'object' && charOrId?.name ? charOrId.name : String(charOrId || '');
      }

      function reactionCaption(kind, key, fallback = '') {
        return reactionTranslations[kind]?.[key]?.[siteLang] || fallback;
      }

      function cafeItemLabel(id, fallback = '') {
        return cafeItemTranslations[id]?.[siteLang] || fallback;
      }

      function applyDomTranslations() {
        const dir = siteLang === 'en' ? 'ltr' : 'rtl';
        document.documentElement.lang = siteLang;
        document.documentElement.dir = dir;
        document.documentElement.dataset.lang = siteLang;
        document.title = tr('إكس دومينو | X DOMINO', 'X DOMINO | Egyptian Domino Club');

        for (const dialog of document.querySelectorAll('dialog.club-dialog')) {
          dialog.setAttribute('dir', dir);
        }
        for (const el of document.querySelectorAll('[data-i18n]')) {
          const val = i18nStrings[el.dataset.i18n]?.[siteLang];
          if (val !== undefined) el.textContent = val;
        }
        for (const el of document.querySelectorAll('[data-i18n-placeholder]')) {
          const val = i18nStrings[el.dataset.i18nPlaceholder]?.[siteLang];
          if (val !== undefined) el.setAttribute('placeholder', val);
        }
        for (const el of document.querySelectorAll('[data-i18n-title]')) {
          const val = i18nStrings[el.dataset.i18nTitle]?.[siteLang];
          if (val !== undefined) el.setAttribute('title', val);
        }
        for (const el of document.querySelectorAll('[data-i18n-aria]')) {
          const val = i18nStrings[el.dataset.i18nAria]?.[siteLang];
          if (val !== undefined) el.setAttribute('aria-label', val);
        }
        for (const btn of document.querySelectorAll('[data-lang-btn]')) {
          btn.setAttribute('aria-pressed', String(btn.dataset.langBtn === siteLang));
        }

        const apkLink = document.getElementById('install-apk-link');
        if (apkLink) {
          const ver = apkLink.dataset.apkVersion || '';
          apkLink.textContent = isEn()
            ? `Download Android App ${ver} (APK)`.replace(/\s+/g, ' ').trim()
            : `تحميل تطبيق أندرويد ${ver} (APK)`.replace(/\s+/g, ' ').trim();
        }

        const rulesList = document.querySelector('#rules-dialog .rules-list');
        if (rulesList) rulesList.innerHTML = rulesListHTML[siteLang];

        for (const [plat, htmlMap] of Object.entries(installPlatformHTML)) {
          const sec = document.querySelector(`#install-dialog [data-install-platform="${plat}"]`);
          if (sec) sec.innerHTML = htmlMap[siteLang];
        }
      }

      function setSiteLanguage(nextLang) {
        const normalized = nextLang === 'en' ? 'en' : 'ar';
        siteLang = normalized;
        const gamesLink = document.getElementById('back-to-games');
        if (gamesLink) gamesLink.textContent = tr('كل الألعاب','All games');
        try { localStorage.setItem(langStorageKey, normalized); } catch {}
        applyDomTranslations();
        if (document.documentElement.dataset.androidMode === 'hall') return;
        if (typeof setChatUnread === 'function') setChatUnread(onlineState.chatUnread || 0);
        const mode = document.getElementById('setup-modal')?.dataset.mode;
        if (mode) document.getElementById('club-setup-title').textContent = getSetupTitle(mode);
        if (onlineState.active && onlineState.roomData) {
          const room = onlineState.roomData;
          if (room.status === 'LOBBY') renderLobby(room);
          else renderHostJoinRequests(room, document.getElementById('game-join-requests'));
        }
        const selectedLabel = document.getElementById('selected-domino-variant');
        if (selectedLabel && typeof selectedVariant !== 'undefined' && selectedVariant) {
          selectedLabel.textContent = dominoVariantName(selectedVariant, typeof selectedClassicScoring !== 'undefined' ? selectedClassicScoring : null);
        }
        if (typeof initAvatarPicker === 'function') initAvatarPicker();
        if (typeof refreshAppearanceLabels === 'function') refreshAppearanceLabels();
        if (typeof renderAccount === 'function') renderAccount(false);
        if (typeof renderClubLobbyHub === 'function') renderClubLobbyHub();
        if (typeof clubFriendsData !== 'undefined' && clubFriendsData && typeof renderFriends === 'function' && document.getElementById('friends-dialog')?.open) {
          renderFriends(clubFriendsData);
        }
        if (engine) {
          if (typeof updateDecisionBar === 'function') updateDecisionBar();
          if (typeof renderSeats === 'function') renderSeats();
          if (typeof renderBoard === 'function') renderBoard();
          if (typeof renderHand === 'function') renderHand();
          if (typeof renderSpectatorHands === 'function') renderSpectatorHands();
          if (engine.turnState === 'ROUND_OVER' && !document.getElementById('result-modal')?.classList.contains('hidden')) showResultModal(true);
          if (typeof updateStatusHeader === 'function') updateStatusHeader();
        }
      }

      function toggleSiteLanguage() {
        setSiteLanguage(siteLang === 'en' ? 'ar' : 'en');
      }

      window.XDominoI18n = { get lang() { return siteLang; }, tr, setSiteLanguage };
