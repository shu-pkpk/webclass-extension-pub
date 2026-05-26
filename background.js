const COURSE_FOLDER_MAP = {
    '8d5215783015764ce951cc9024a8efa9': 'molecular-biology',
    'fdc0989de1e818adafa59ccf8f40c39a': 'molecular-genetics',
    '3c58a2eebd8d277e8a23660cba8607f2': 'medicine-and-research',
    '38a9d09f451ee1cb82f6c6770d88ca9d': 'medicine-and-society',
    '14f26982e6d4628008ca1272a3a3cfcd': 'medical-chemistry-2',
    '1af3888f3b4f25f3c99c6d09ca8bdbf7': 'medical-ethics',
    '9b3e1287ccdd818baae60be6ec73c9c1': 'patient-encounter',
    '19e2e404088da5a87f17b10be54392ce': 'early-clinical-training-2',
    '49f9ee1ac60effa5895a47682fb6198e': 'biochemistry',
    '235d2308e5452e1b8e1cbcd801b9d6e2': 'physiology-2',
    '6d5e784a3c6676d64fae08ec8417ae70': 'physiology-1',
    '06b305e2e2aefec207ec25f0bf93018e': 'cell-biology',
    '28e51271a617bb1de7d40b2472c43118': 'behavioral-science',
    '6b114e2b135f7aac169bc428f00951aa': 'anatomy-2',
    'aea2184cf7cd67f5ea205f70e8a9a8ab': 'anatomy-1',
};

chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
    if (!item.url.includes('gymnast15.med.kagawa-u.ac.jp')) {
        suggest();
        return;
    }

    const ext = item.filename.split('.').pop().toLowerCase();
    if (!['pdf', 'pptx', 'ppt', 'docx', 'doc', 'xlsx', 'xls'].includes(ext)) {
        suggest();
        return;
    }

    const urlMatch = item.url.match(/\/webclass\/data\/course\/[a-f0-9]{2}\/([a-f0-9]{32})\//);
    const folder = urlMatch ? COURSE_FOLDER_MAP[urlMatch[1]] : null;

    chrome.storage.local.get('wc-current-chapter', data => {
        const title = data['wc-current-chapter'];
        const safe = (title || item.filename.replace(/\.[^.]+$/, ''))
            .replace(/[/\\:*?"<>|]/g, '-')
            .trim();

        suggest({ filename: folder ? `${folder}_${safe}.${ext}` : `${safe}.${ext}` });
    });

    return true;
});
