import { getDevGithubToken } from '../../../test/helpers/get-dev-github-token.js';
import { fetchAuthorId } from './fetch-author-id.js';

const githubToken = getDevGithubToken();

describe('fetchAuthorId', () => {
  describe('author = null', () => {
    it('returns null', async () => {
      const options = {
        githubToken,
        author: null,
      };

      expect(await fetchAuthorId(options)).toEqual(null);
    });
  });

  describe('author is "sorenlouv"', () => {
    it('returns author id', async () => {
      const options = {
        githubToken,
        author: 'sorenlouv',
      };

      expect(await fetchAuthorId(options)).toEqual('MDQ6VXNlcjIwOTk2Ng==');
    });
  });
});
