import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ImageAssetRecord,
  ResearchCandidateBundle,
  ResearchEventRecord,
} from '../src/shared/visualResearchTypes.ts';
import {
  normalizeExternalCandidateToAsset,
  stripHtmlToCleanText,
} from '../server/visualResearch/metadataExtractor.ts';
import {
  buildDeterministicSearchQueries,
  generateVisualRequirements,
} from '../server/visualResearch/requirementGenerator.ts';
import {
  evaluateMetadataAndScoreCandidate,
  sortVerifiedCandidates,
} from '../server/visualResearch/verificationEngine.ts';
import { evaluateQueryMatch } from '../server/freeImageProviders.ts';
import {
  evaluateNewsQueryRelevance,
  extractNewsQueryTokens,
} from '../server/newsProviders.ts';
import { detectSceneVisualGap } from '../server/visualResearch/gapDetector.ts';
import {
  getVisualResearchProviderCatalog,
  parseLibraryOfCongressResults,
  parseWikimediaCommonsPages,
} from '../server/visualResearch/searchAdapters.ts';
import {
  appendApprovalHistory,
  loadProjectVisualResearch,
  RESEARCH_DIR,
  saveSceneResearchResult,
} from '../server/visualResearchStore.ts';

function makeWestNewGuinea1962Event(overrides: Partial<ResearchEventRecord> = {}): ResearchEventRecord {
  const base: ResearchEventRecord = {
    id: 'evt-test-1962',
    projectId: 'test-proj-vr',
    sceneId: 'scene-01',
    sceneTitle: 'Perjanjian New York 1962 dan Transisi Politik Papua',
    yearLocation: 'New York / West New Guinea, 1962',
    narrationText:
      'Pada tahun 1962, Papua mengalami perubahan politik besar setelah perjanjian antara Belanda dan Indonesia.',
    factualClaims: [
      'New York Agreement signed in 1962 between Indonesia and the Netherlands regarding West New Guinea',
    ],
    eventName: 'New York Agreement West New Guinea political transition 1962',
    eventDescription:
      'Diplomatic agreement transferring administration of West New Guinea in 1962.',
    historicalPeriod: '1962',
    exactDate: '1962-08-15',
    approximateDate: '1962',
    dateConfidence: 'exact',
    geographicLocation: 'West New Guinea',
    historicalPlaceAliases: ['West New Guinea', 'Irian Barat', 'Hollandia', 'Netherlands New Guinea'],
    peopleInvolved: ['Subandrio', 'Ellsworth Bunker'],
    organizationsInvolved: ['UNTEA', 'United Nations'],
    historicalContext: '1962 diplomatic resolution over West New Guinea.',
    segmentCategory: 'DOCUMENTED_EVENT',
    requiredVisualSubject: [
      'New York Agreement 1962',
      'West New Guinea archival photo',
      'UNTEA administration',
    ],
    requiredVisualType: ['AUTHENTIC_EVENT_PHOTO', 'ARCHIVAL_DOCUMENT', 'HISTORICAL_MAP'],
    excludedVisualContexts: ['modern Papua city skyline', 'modern tourist resort'],
    searchPriority: 'high',
    allowSupportingVisuals: true,
    searchQueries: [],
    positiveKeywords: [
      'new york agreement',
      'west new guinea',
      '1962',
      'untea',
      'irian barat',
      'subandrio',
      'hollandia',
    ],
    negativeKeywords: ['modern tourist resort', 'modern city skyline 2024'],
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
  return base;
}

function makeAsset(overrides: Partial<ImageAssetRecord> = {}): ImageAssetRecord {
  return {
    id: 'asset-test-1',
    projectId: 'test-proj-vr',
    sceneId: 'scene-01',
    providerId: 'wikimedia-commons',
    imageUrl: 'https://upload.wikimedia.org/wikipedia/commons/e/e9/New_York_Agreement_1962.jpg',
    thumbnailUrl: 'https://upload.wikimedia.org/wikipedia/commons/e/e9/New_York_Agreement_1962.jpg',
    sourcePageUrl: 'https://commons.wikimedia.org/wiki/File:New_York_Agreement_1962.jpg',
    sourceName: 'Wikimedia Commons',
    sourceDomain: 'upload.wikimedia.org',
    title: 'Signing of the New York Agreement on West New Guinea (1962)',
    caption: 'Diplomatic signing ceremony on West New Guinea in August 1962',
    description: 'Archival photograph of the 1962 New York Agreement over West New Guinea and UNTEA.',
    dateTaken: '1962-08-15',
    datePublished: null,
    authorOrPhotographer: 'United Nations Photo',
    creditLine: 'UN Archives',
    licenseType: 'Public domain',
    licenseUrl: 'https://creativecommons.org/publicdomain/mark/1.0/',
    usageRestrictions: null,
    copyrightStatus: 'Public domain',
    width: 1200,
    height: 900,
    mimeType: 'image/jpeg',
    rawMetadataSummary: '1962 West New Guinea UNTEA agreement',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

test('metadataExtractor: preserves null for missing metadata, strips HTML, and blocks unsafe URLs', () => {
  assert.equal(stripHtmlToCleanText('<p>Foto <b>Arsip</b> &amp; Peta</p>'), 'Foto Arsip & Peta');
  assert.equal(stripHtmlToCleanText('Unknown'), null);
  assert.equal(stripHtmlToCleanText('n/a'), null);

  const privateIpRejected = normalizeExternalCandidateToAsset({
    projectId: 'p1',
    sceneId: 's1',
    raw: {
      providerId: 'wikimedia-commons',
      imageUrl: 'http://127.0.0.1/internal.jpg',
      sourceName: 'Test',
    },
  });
  assert.equal(privateIpRejected, null);

  const minimalValid = normalizeExternalCandidateToAsset({
    projectId: 'p1',
    sceneId: 's1',
    raw: {
      providerId: 'wikimedia-commons',
      imageUrl: 'https://upload.wikimedia.org/wikipedia/commons/a/a1/Archive_1962.jpg',
      sourceName: 'Wikimedia Commons',
      title: '<span>Archive 1962</span>',
      authorOrPhotographer: null,
      dateTaken: undefined,
      licenseType: 'not provided',
    },
  });
  assert.ok(minimalValid);
  assert.equal(minimalValid.title, 'Archive 1962');
  assert.equal(minimalValid.authorOrPhotographer, null);
  assert.equal(minimalValid.dateTaken, null);
  assert.equal(minimalValid.licenseType, null);
});

test('requirementGenerator: builds deterministic multilingual historical queries & keywords', () => {
  const event = makeWestNewGuinea1962Event();
  const generated = buildDeterministicSearchQueries(event);
  assert.ok(generated.searchQueries.length >= 3);
  assert.ok(generated.searchQueries.some((q) => q.query.includes('1962')));
  assert.ok(generated.searchQueries.some((q) => q.query.toLowerCase().includes('west new guinea')));
  assert.ok(generated.positiveKeywords.includes('1962'));
  assert.ok(generated.negativeKeywords.some((n) => n.includes('modern tourist resort')));
});

test('verificationEngine: verifies authentic 1962 archive photo as VERIFIED_PRIMARY', () => {
  const event = makeWestNewGuinea1962Event();
  const asset = makeAsset();
  const ver = evaluateMetadataAndScoreCandidate({ event, asset });

  assert.equal(ver.verificationStatus, 'VERIFIED_PRIMARY');
  assert.equal(ver.imageClassification, 'AUTHENTIC_EVENT_PHOTO');
  assert.equal(ver.stageResults.temporalStatus, 'match');
  assert.equal(ver.stageResults.geographicStatus, 'match');
  assert.equal(ver.hardRejectionReasons.length, 0);
  assert.ok(ver.overallConfidenceScore >= 72);
});

test('verificationEngine: rejects temporal mismatch (2022 modern photo for 1962 event)', () => {
  const event = makeWestNewGuinea1962Event();
  const modernAsset = makeAsset({
    id: 'asset-modern-2022',
    imageUrl: 'https://example.org/papua-festival-2022.jpg',
    title: 'Festival Budaya Modern Papua 2022',
    caption: 'Modern celebration in Papua photographed in 2022',
    description: 'Taken in 2022 with modern smartphones.',
    dateTaken: '2022-07-10',
  });
  const ver = evaluateMetadataAndScoreCandidate({ event, asset: modernAsset });

  assert.equal(ver.verificationStatus, 'REJECTED');
  assert.equal(ver.stageResults.temporalStatus, 'mismatch');
  assert.ok(ver.hardRejectionReasons.length > 0);
});

test('verificationEngine: rejects watermarked agency preview and low-res (<320x220) images', () => {
  const event = makeWestNewGuinea1962Event();

  const watermarked = makeAsset({
    id: 'asset-watermark',
    creditLine: 'Getty Images Preview Sample',
  });
  const verWatermarked = evaluateMetadataAndScoreCandidate({ event, asset: watermarked });
  assert.equal(verWatermarked.verificationStatus, 'REJECTED');
  assert.equal(verWatermarked.stageResults.dedupOk, false);

  const lowRes = makeAsset({
    id: 'asset-lowres',
    width: 180,
    height: 120,
  });
  const verLowRes = evaluateMetadataAndScoreCandidate({ event, asset: lowRes });
  assert.equal(verLowRes.verificationStatus, 'REJECTED');
  assert.equal(verLowRes.stageResults.formatOk, false);
});

test('verificationEngine: classifies illustrations & stock honestly without promoting to VERIFIED_PRIMARY', () => {
  const strictEvent = makeWestNewGuinea1962Event({
    requiredVisualType: ['AUTHENTIC_EVENT_PHOTO'],
    allowSupportingVisuals: false,
  });

  const illustrationAsset = makeAsset({
    id: 'asset-illus',
    title: 'Historical Illustration of West New Guinea 1962',
    description: 'Lithograph painting depicting diplomacy in 1962 over West New Guinea.',
  });
  const verIllus = evaluateMetadataAndScoreCandidate({
    event: strictEvent,
    asset: illustrationAsset,
  });
  assert.equal(verIllus.imageClassification, 'HISTORICAL_ILLUSTRATION');
  assert.notEqual(verIllus.verificationStatus, 'VERIFIED_PRIMARY');

  const stockAsset = makeAsset({
    id: 'asset-stock',
    providerId: 'openverse',
    sourceDomain: 'images.unsplash.com',
    sourceName: 'Unsplash',
    title: 'West New Guinea tropical coast 1962 archive look',
  });
  const verStock = evaluateMetadataAndScoreCandidate({
    event: strictEvent,
    asset: stockAsset,
  });
  assert.equal(verStock.imageClassification, 'CONTEXTUAL_STOCK');
  assert.notEqual(verStock.verificationStatus, 'VERIFIED_PRIMARY');
});

test('verificationEngine: sortVerifiedCandidates orders PRIMARY > SUPPORTING > REVIEW > REJECTED', () => {
  const event = makeWestNewGuinea1962Event();
  const primary: ResearchCandidateBundle = {
    asset: makeAsset({ id: 'a1' }),
    verification: evaluateMetadataAndScoreCandidate({
      event,
      asset: makeAsset({ id: 'a1' }),
    }),
  };
  const supporting: ResearchCandidateBundle = {
    asset: makeAsset({
      id: 'a2',
      title: 'Historical Map of West New Guinea 1962',
      description: 'Archival cartography map of West New Guinea territory 1962.',
    }),
    verification: evaluateMetadataAndScoreCandidate({
      event,
      asset: makeAsset({
        id: 'a2',
        title: 'Historical Map of West New Guinea 1962',
        description: 'Archival cartography map of West New Guinea territory 1962.',
      }),
    }),
  };
  const rejected: ResearchCandidateBundle = {
    asset: makeAsset({ id: 'a3', dateTaken: '2023-05-01' }),
    verification: evaluateMetadataAndScoreCandidate({
      event,
      asset: makeAsset({ id: 'a3', dateTaken: '2023-05-01' }),
    }),
  };

  const sorted = sortVerifiedCandidates([rejected, supporting, primary]);
  assert.equal(sorted[0].asset.id, 'a1');
  assert.equal(sorted[0].verification.verificationStatus, 'VERIFIED_PRIMARY');
  assert.equal(sorted[1].asset.id, 'a2');
  assert.equal(sorted[1].verification.verificationStatus, 'VERIFIED_SUPPORTING');
  assert.equal(sorted[2].asset.id, 'a3');
  assert.equal(sorted[2].verification.verificationStatus, 'REJECTED');
});

test('gapDetector: detects NO_CANDIDATES, ALL_REJECTED, and NO_PRIMARY_PHOTO_FOUND accurately', () => {
  const event = makeWestNewGuinea1962Event();

  const noCandGap = detectSceneVisualGap({ event, candidates: [] });
  assert.equal(noCandGap?.gapType, 'NO_CANDIDATES');

  const rejectedBundle: ResearchCandidateBundle = {
    asset: makeAsset({ id: 'r1', dateTaken: '2024-01-01' }),
    verification: evaluateMetadataAndScoreCandidate({
      event,
      asset: makeAsset({ id: 'r1', dateTaken: '2024-01-01' }),
    }),
  };
  const allRejGap = detectSceneVisualGap({ event, candidates: [rejectedBundle] });
  assert.equal(allRejGap?.gapType, 'ALL_REJECTED');

  const supportingBundle: ResearchCandidateBundle = {
    asset: makeAsset({
      id: 's1',
      title: 'Historical Map of West New Guinea 1962',
      description: 'Map of West New Guinea 1962.',
    }),
    verification: evaluateMetadataAndScoreCandidate({
      event,
      asset: makeAsset({
        id: 's1',
        title: 'Historical Map of West New Guinea 1962',
        description: 'Map of West New Guinea 1962.',
      }),
    }),
  };
  const noPrimaryGap = detectSceneVisualGap({ event, candidates: [supportingBundle] });
  assert.equal(noPrimaryGap?.gapType, 'NO_PRIMARY_PHOTO_FOUND');
  assert.equal(noPrimaryGap?.supportingCandidatesCount, 1);

  const primaryBundle: ResearchCandidateBundle = {
    asset: makeAsset({ id: 'p1' }),
    verification: evaluateMetadataAndScoreCandidate({
      event,
      asset: makeAsset({ id: 'p1' }),
    }),
  };
  const resolvedGap = detectSceneVisualGap({ event, candidates: [primaryBundle] });
  assert.equal(resolvedGap, null);
});

test('searchAdapters parsers & provider catalog report honest configuration and parse metadata', () => {
  const parsedWiki = parseWikimediaCommonsPages({
    '123': {
      title: 'File:UNTEA_Flag_Hollandia_1962.jpg',
      imageinfo: [
        {
          mime: 'image/jpeg',
          url: 'https://upload.wikimedia.org/wikipedia/commons/1/12/UNTEA_Flag_Hollandia_1962.jpg',
          thumburl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/1/12/UNTEA_Flag_Hollandia_1962.jpg/1280px-UNTEA_Flag_Hollandia_1962.jpg',
          thumbwidth: 1280,
          thumbheight: 853,
          descriptionurl: 'https://commons.wikimedia.org/wiki/File:UNTEA_Flag_Hollandia_1962.jpg',
          extmetadata: {
            ObjectName: { value: 'UNTEA ceremony in Hollandia 1962' },
            ImageDescription: { value: '<p>Hoisting the UN flag in Hollandia, 1962</p>' },
            Artist: { value: 'Nationaal Archief' },
            DateTimeOriginal: { value: '1962-10-01' },
            LicenseShortName: { value: 'CC BY-SA 3.0' },
          },
        },
      ],
    },
  });
  assert.equal(parsedWiki.length, 1);
  assert.equal(parsedWiki[0].authorOrPhotographer, 'Nationaal Archief');
  assert.equal(parsedWiki[0].dateTaken, '1962-10-01');
  assert.equal(parsedWiki[0].licenseType, 'CC BY-SA 3.0');
  assert.equal(parsedWiki[0].caption, 'Hoisting the UN flag in Hollandia, 1962');

  const parsedLoc = parseLibraryOfCongressResults([
    {
      url: 'https://www.loc.gov/pictures/item/2004671900/',
      title: 'Signing of Treaty, 1962',
      date: '1962',
      contributor: ['Bettmann Studio'],
      rights: ['No known restrictions on publication.'],
      image_url: [
        'https://tile.loc.gov/storage-services/service/pnp/ppmsca/01000/01000_150px.jpg',
        'https://tile.loc.gov/storage-services/service/pnp/ppmsca/01000/01000r.jpg',
      ],
    },
  ]);
  assert.equal(parsedLoc.length, 1);
  assert.equal(parsedLoc[0].providerId, 'loc');
  assert.equal(parsedLoc[0].authorOrPhotographer, 'Bettmann Studio');
  assert.equal(parsedLoc[0].imageUrl.endsWith('01000r.jpg'), true);

  const catalog = getVisualResearchProviderCatalog();
  const ap = catalog.find((p) => p.providerId === 'ap-images');
  const wiki = catalog.find((p) => p.providerId === 'wikimedia-commons');
  assert.equal(ap?.status, 'not_configured');
  assert.equal(ap?.configured, false);
  assert.equal(wiki?.configured, true);
});

test('visualResearchStore: saves and reloads scene research & approval history cleanly', () => {
  const tempProjectId = `test-unit-vr-${Date.now()}`;
  const targetFile = path.join(RESEARCH_DIR, `${tempProjectId}.json`);
  try {
    const event = makeWestNewGuinea1962Event({ projectId: tempProjectId });
    const asset = makeAsset({ projectId: tempProjectId });
    const verification = evaluateMetadataAndScoreCandidate({ event, asset });

    saveSceneResearchResult({
      projectId: tempProjectId,
      sceneId: 'scene-01',
      event,
      candidates: [{ asset, verification }],
      providerReports: [],
      gap: null,
      approvals: [],
      updatedAt: new Date().toISOString(),
    });

    appendApprovalHistory({
      id: 'appr-test-1',
      projectId: tempProjectId,
      sceneId: 'scene-01',
      shotId: null,
      assetId: asset.id,
      verificationId: verification.id,
      action: 'approved_timeline',
      appliedLocalUrl: '/media/test/approved.jpg',
      selectedBy: 'user',
      reason: 'Cocok secara faktual',
      createdAt: new Date().toISOString(),
    });

    const loaded = loadProjectVisualResearch(tempProjectId);
    assert.equal(loaded.projectId, tempProjectId);
    assert.equal(loaded.candidatesByScene['scene-01']?.length, 1);
    assert.equal(loaded.approvals.length, 1);
    assert.equal(loaded.approvals[0].action, 'approved_timeline');
  } finally {
    if (fs.existsSync(targetFile)) {
      fs.unlinkSync(targetFile);
    }
  }
});

test('search relevance: rejects unrelated entities matching only generic words in freeImageProviders', () => {
  const q = 'gunung merapi meletus';
  assert.equal(evaluateQueryMatch('Gunung Sinabung volcano ash eruption', q).isRelevant, false);
  assert.equal(evaluateQueryMatch('Mount Marapi in West Sumatra', q).isRelevant, false);
  assert.equal(evaluateQueryMatch('Daftar gunung berapi di Indonesia', q).isRelevant, false);
  assert.equal(evaluateQueryMatch('Mount Merapi eruption 2010 Yogyakarta', q).isRelevant, true);
});

test('search relevance: news provider filters by title/summary only and ranks exact matches highest', () => {
  const tokens = extractNewsQueryTokens('banjir di jakarta');
  assert.deepEqual(tokens, ['banjir', 'jakarta']);

  const offTopic = evaluateNewsQueryRelevance(
    { title: 'Mahasiswa ITS Kembangkan Kaki Prostetik', summary: 'Inovasi kampus Surabaya.' },
    'banjir di jakarta',
    tokens
  );
  assert.equal(offTopic.matched, false);

  const partial = evaluateNewsQueryRelevance(
    { title: 'Harga Emas Hari Ini Stabil', summary: 'Pasar logam mulia di Jakarta ramai.' },
    'banjir di jakarta',
    tokens
  );
  const exact = evaluateNewsQueryRelevance(
    { title: 'Banjir Jakarta Rendam Sejumlah Ruas Jalan', summary: 'Genangan air di Jakarta Selatan.' },
    'banjir di jakarta',
    tokens
  );
  assert.equal(partial.matched, true);
  assert.equal(exact.matched, true);
  assert.ok(exact.tier > partial.tier);
  assert.ok(exact.score > partial.score);
});

test('requirementGenerator: isolates customQueries without mixing unrelated deterministic scene queries', async () => {
  const event = makeWestNewGuinea1962Event();
  const overridden = await generateVisualRequirements(event, {
    customQueries: ['Gunung Merapi 2010'],
  });
  assert.equal(overridden.searchQueries.length, 1);
  assert.equal(overridden.searchQueries[0].query, 'Gunung Merapi 2010');
  assert.equal(overridden.searchQueries[0].strategy, 'user_override');
  assert.ok(overridden.positiveKeywords.includes('Merapi'));
});

