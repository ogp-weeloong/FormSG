import { FormAuthType } from 'formsg-shared/types'
import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'

import { MYINFO_LOGIN_COOKIE_NAME } from 'src/app/modules/myinfo/myinfo.constants'
import getMyInfoHashModel from 'src/app/modules/myinfo/myinfo_hash.model'
import {
  CpOidcClient,
  SpOidcClient,
} from 'src/app/modules/spcp/spcp.oidc.client'

export const RESPONDENT_NRIC = 'S1234567D'
export const RESPONDENT_UEN = 'T16LL0604C'

const HASH_LIFETIME_MS = 60_000

/** The form's login type, named as in the reference file names. */
export type Login = 'no-login' | 'singpass' | 'corppass' | 'myinfo'

const AUTH_TYPES: Record<Login, FormAuthType> = {
  'no-login': FormAuthType.NIL,
  singpass: FormAuthType.SP,
  corppass: FormAuthType.CP,
  myinfo: FormAuthType.MyInfo,
}

export const loginFormOptions = (login: Login): Record<string, unknown> =>
  login === 'no-login'
    ? {}
    : {
        authType: AUTH_TYPES[login],
        esrvcId: 'mockEsrvcId',
        // Without this setting, the payload holds no NRIC, FIN or UEN.
        isSubmitterIdCollectionEnabled: true,
      }

/**
 * Makes the backend accept the returned cookies as a logged-in respondent.
 *
 * Replaces only the check with Singpass, Corppass or Myinfo.
 */
export const logIn = async (
  login: Login,
  formId: string,
): Promise<string[]> => {
  switch (login) {
    case 'no-login':
      return []
    case 'singpass':
      jest
        .spyOn(SpOidcClient.prototype, 'verifyJwt')
        .mockResolvedValue({ userName: RESPONDENT_NRIC })
      return ['jwtSp=mockJwt']
    case 'corppass':
      jest.spyOn(CpOidcClient.prototype, 'verifyJwt').mockResolvedValue({
        userName: RESPONDENT_UEN,
        userInfo: RESPONDENT_NRIC,
      })
      return ['jwtCp=mockJwt']
    case 'myinfo':
      jest
        .spyOn(jwt, 'verify')
        .mockReturnValue({ uinFin: RESPONDENT_NRIC } as never)
      // The backend rejects a Myinfo submission that has no stored hashes.
      await getMyInfoHashModel(mongoose).updateHashes(
        RESPONDENT_NRIC,
        formId,
        {},
        HASH_LIFETIME_MS,
      )
      // The "j:" prefix marks a JSON cookie.
      return [`${MYINFO_LOGIN_COOKIE_NAME}=j:${encodeURIComponent('mockJwt')}`]
  }
}
